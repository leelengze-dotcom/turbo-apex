import * as THREE from 'three';
import { approach, clamp, DEG, lerp, smoothstep, wrapAngle } from '../core/math';
import { type Track, TrackPos } from '../track/Track';
import type { CarPhysicsSpec, CarSpec } from './CarSpecs';

export interface CarInput {
  throttle: number;
  brake: number;
  /** -1 = full left, +1 = full right */
  steer: number;
  drift: boolean;
  shiftUp: boolean;
  shiftDown: boolean;
  /** Set by the AI: its short brake dabs must not count as the player's brake-tap drift technique. */
  noTapDrift?: boolean;
}

export const newInput = (): CarInput => ({ throttle: 0, brake: 0, steer: 0, drift: false, shiftUp: false, shiftDown: false });

/** Latest known state of a car simulated on the other computer (online). */
export interface PuppetTarget {
  x: number;
  z: number;
  h: number;
  vx: number;
  vz: number;
  yaw: number;
  steer: number;
  slip: number;
  skid: number;
  rpm: number;
  rpmFrac: number;
  gear: number;
  drift: boolean;
  frozen: boolean;
  wall: boolean;
  /** Local race time when it arrived. */
  recv: number;
  /** How old it already was on arrival (seconds). */
  age: number;
}

/** Extrapolate a snapshot at most this far; beyond it the car is held where it was last seen. */
const PUPPET_MAX_AHEAD = 0.5;

const WHEELBASE = 2.65;
const MAX_STEER = 0.6;
/** Yaw-rate headroom over the grip limit (shared by step() and maxYawRate so the AI stays in sync). */
const GRIP_YAW = 1.12;

/** Low speed counts as at least this fast for steering, so a car stalled against a wall can still turn out. */
const steerSpeed = (v: number): number => Math.max(v, Math.min(v * 6, 7));
const HALF_W = 0.98;
const TMP = new THREE.Vector3();

function torqueCurve(rf: number): number {
  if (rf < 0.15) return 0.64;
  if (rf < 0.8) return 0.64 + ((rf - 0.15) / 0.65) * 0.36;
  return 1.0 - (rf - 0.8) * 0.5;
}

/**
 * Arcade car model, integrated at a fixed timestep.
 * Grip mode: yaw rate from steering limited by lateral grip, lateral velocity damped.
 * Drift mode: kinematic slide; the player steers the line and the slip angle.
 */
export class CarPhysics {
  readonly p: CarPhysicsSpec;
  manual = false;
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  vx = 0;
  vz = 0;
  yawRate = 0;
  prevX = 0;
  prevY = 0;
  prevZ = 0;
  prevHeading = 0;

  steer = 0;
  gear = 1;
  rpm = 900;
  rpmFrac = 0;
  shiftTimer = 0;
  limiter = false;
  frozen = false;

  drift = false;
  driftDir = 0;
  driftTime = 0;
  slip = 0;
  private counterTime = 0;
  private releaseTime = 0;
  private postDrift = 0;
  /** Smoothed rotation rate of the travel direction while drifting (rad/s). */
  private driftW = 0;
  private brakeHeld = 0;
  private wasDriftHeld = false;
  /** Time spent scraping a wall / on the grass while sliding (ends the drift so the car recovers). */
  private driftTrouble = 0;
  /** After a forced drift exit, Space must be released before a new drift can start. */
  private driftLock = false;
  private straightTime = 0;

  readonly pos = new TrackPos();
  hint = -1;
  offroad = 0;
  kerb = 0;
  wallContact = 0;
  slipstream = 0;
  /** AI rubber-band multiplier on engine force. */
  catchup = 1;
  launchBoost = 0;
  wheelspin = 0;

  // per-frame events (read & cleared by the race)
  impact = 0;
  impactX = 0;
  impactZ = 0;
  shiftEvent = 0;
  driftEnded = 0;

  // visuals
  roll = 0;
  pitch = 0;
  skid = 0;
  distStep = 0;
  latAccel = 0;
  private lastVF = 0;

  constructor(readonly spec: CarSpec) {
    this.p = spec.phys;
    this.rpm = spec.engine.idle;
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vz);
  }
  get forwardSpeed(): number {
    return this.vx * Math.sin(this.heading) + this.vz * Math.cos(this.heading);
  }
  get kmh(): number {
    return this.speed * 3.6;
  }
  get gearCount(): number {
    return this.p.gearTop.length;
  }

  place(track: Track, s: number, d: number, heading?: number): void {
    const v = track.pointAt(s, d, TMP);
    this.x = v.x;
    this.y = v.y;
    this.z = v.z;
    this.heading = heading ?? track.headingAt(s);
    this.vx = 0;
    this.vz = 0;
    this.yawRate = 0;
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevZ = this.z;
    this.prevHeading = this.heading;
    this.hint = -1;
    track.project(this.x, this.z, -1, this.pos);
    this.hint = this.pos.i;
    this.drift = false;
    this.slip = 0;
    this.gear = 1;
    this.steer = 0;
  }

  private gTop(g: number): number {
    return this.p.gearTop[clamp(g, 1, this.p.gearTop.length) - 1] / 3.6;
  }

  /**
   * The yaw rate full lock gives in grip mode right now, turning toward `turnDir` (+1 left, -1 right).
   * Same formula as the grip branch of step(), so a driver can ask for exactly the yaw a path needs.
   */
  maxYawRate(turnDir: number): number {
    const P = this.p;
    const v = Math.max(this.speed, 0.5);
    const bankHelp = clamp(turnDir * this.pos.bank, -0.15, 0.35);
    const surf = 1 - this.offroad * (0.28 * P.offroad);
    const latMax = P.latMax * surf * (1 + bankHelp * 1.8);
    const yawKin = (steerSpeed(v) * Math.tan(MAX_STEER * P.steer)) / WHEELBASE;
    return Math.min(yawKin, (latMax / v) * GRIP_YAW);
  }

  step(dt: number, inp: CarInput, track: Track): void {
    const P = this.p;
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevZ = this.z;
    this.prevHeading = this.heading;

    // ---------------------------------------------------------- steering input
    const target = clamp(inp.steer, -1, 1);
    const returning = Math.abs(target) < Math.abs(this.steer) || Math.sign(target) !== Math.sign(this.steer);
    this.steer = approach(this.steer, target, (returning ? 9.5 : 6.5) * dt);

    let h = this.heading;
    let fx = Math.sin(h);
    let fz = Math.cos(h);
    let vF = this.vx * fx + this.vz * fz;
    const speed = Math.hypot(this.vx, this.vz);
    const N = P.gearTop.length;

    // ---------------------------------------------------------- gearbox
    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    if (this.manual) {
      if (inp.shiftUp && this.gear < N) {
        this.gear++;
        this.shiftTimer = 0.09;
        this.shiftEvent = 1;
      }
      if (inp.shiftDown && this.gear > 1) {
        this.gear--;
        this.shiftTimer = 0.09;
        this.shiftEvent = -1;
      }
    } else if (this.shiftTimer <= 0) {
      const rf = Math.abs(vF) / this.gTop(this.gear);
      if (rf > 0.965 && this.gear < N && inp.throttle > 0.1) {
        this.gear++;
        this.shiftTimer = 0.22;
        this.shiftEvent = 1;
      } else if (this.gear > 1 && Math.abs(vF) < this.gTop(this.gear - 1) * 0.66) {
        this.gear--;
        this.shiftTimer = 0.1;
        this.shiftEvent = -1;
      }
    }
    inp.shiftUp = false;
    inp.shiftDown = false;

    // ---------------------------------------------------------- engine
    const eng = this.spec.engine;
    if (this.frozen) {
      const targetRf = inp.throttle > 0 ? 0.92 : 0;
      this.rpmFrac = approach(this.rpmFrac, targetRf, (inp.throttle > 0 ? 1.6 : 1.1) * dt);
      this.rpm = eng.idle + this.rpmFrac * (eng.redline - eng.idle);
      this.vx = 0;
      this.vz = 0;
      this.skid = this.rpmFrac > 0.85 ? 0.25 : 0;
      this.distStep = 0;
      return;
    }
    const gTop = this.gTop(this.gear);
    const rfRaw = Math.abs(vF) / gTop;
    this.rpmFrac = rfRaw;
    this.limiter = rfRaw >= 0.995 && inp.throttle > 0.2;
    const gearMul = Math.pow(P.gearTop[N - 1] / P.gearTop[this.gear - 1], 0.45);
    let force = P.accel * gearMul * torqueCurve(Math.min(1, rfRaw)) * inp.throttle * this.catchup;
    const traction = (this.spec.id === 'badger' ? 12.5 : 11) * (1 - this.offroad * 0.3);
    force = Math.min(force, traction * this.catchup);
    if (this.shiftTimer > 0) force *= 0.2;
    if (this.limiter) force = 0;
    if (this.wheelspin > 0) {
      force *= 0.55;
      this.wheelspin -= dt;
    }
    if (this.launchBoost > 0) {
      force += 5 * this.launchBoost * inp.throttle;
      this.launchBoost = Math.max(0, this.launchBoost - dt * 0.7);
    }
    const vmax = (P.topSpeed / 3.6) * this.catchup;
    const kDrag = (P.accel * 0.92 * this.catchup) / (vmax * vmax);
    let drag = kDrag * vF * Math.abs(vF) * (1 - 0.42 * this.slipstream);
    drag += Math.sign(vF) * (0.3 + (inp.throttle < 0.05 ? 1.4 * Math.min(1, rfRaw) : 0));
    // over-rev engine braking (manual downshift too early)
    if (rfRaw > 1.02) drag += Math.sign(vF) * (rfRaw - 1) * 30;
    // off-road
    if (this.offroad > 0) {
      const pen = P.offroad;
      const vOff = vmax * lerp(0.56, 0.85, 1 - Math.min(1, pen));
      drag += Math.sign(vF) * this.offroad * pen * (2.2 + Math.abs(vF) * 0.05);
      if (Math.abs(vF) > vOff) drag += Math.sign(vF) * this.offroad * (Math.abs(vF) - vOff) * 1.1;
    }
    let brakeF = 0;
    if (inp.brake > 0.05) {
      if (vF > 0.8) brakeF = P.brake * inp.brake;
      else if (inp.throttle < 0.1) force = -5 * inp.brake; // reverse
    }
    this.brakeHeld = inp.brake > 0.3 ? this.brakeHeld + dt : this.brakeHeld;

    // ---------------------------------------------------------- drift entry
    const turnDir = -Math.sign(this.steer);
    const bank = this.pos.bank;
    const bankHelp = clamp(turnDir * bank, -0.15, 0.35);
    const surf = 1 - this.offroad * (0.28 * P.offroad);
    const latMax = P.latMax * surf * (1 + bankHelp * 1.8);
    if (!inp.drift) this.driftLock = false;
    if (!this.drift && speed > 14 && vF > 0 && !this.driftLock) {
      const space = inp.drift;
      // the direction comes from what the player is pressing now, not the (lagging) wheel angle
      const want = Math.abs(inp.steer) > 0.3 ? inp.steer : this.steer;
      const wheelIn = Math.sign(want) === Math.sign(this.steer) ? Math.abs(this.steer) : 0;
      let start = false;
      if (space && Math.abs(want) > 0.3 && (wheelIn > 0.2 || Math.abs(inp.steer) > 0.5) && (!this.wasDriftHeld || Math.abs(want) > 0.5)) start = true;
      // brake-tap entry
      if (!inp.noTapDrift && inp.brake <= 0.3 && this.brakeHeld > 0 && this.brakeHeld < 0.35 && Math.abs(this.steer) > 0.55 && speed > 24) start = true;
      if (start) {
        this.drift = true;
        this.driftDir = -Math.sign(want) || 1;
        this.driftTime = 0;
        this.straightTime = 0;
        this.counterTime = 0;
        this.releaseTime = 0;
        const phi = Math.atan2(this.vx, this.vz);
        this.slip = wrapAngle(this.heading - phi);
        // carry the current turn into the slide so the path does not kink at the moment of entry
        this.driftW = this.yawRate;
      }
    }
    if (inp.brake <= 0.3) this.brakeHeld = 0;
    this.wasDriftHeld = inp.drift;

    if (this.drift) {
      // ---------------------------------------------------------- drift mode
      const D = this.driftDir;
      // c: +1 = steering into the slide, 0 = wheel straight, -1 = counter-steer
      const c = clamp(-this.steer * D, -1, 1);
      this.driftTime += dt;
      const V0 = Math.max(speed, 0.001);
      // hold the turn = full arc, let go = wider arc, counter-steer = straighten; braking tightens it
      const arc = (c >= 0 ? lerp(0.62, 1.0, c) : lerp(0.62, 0.3, -c)) * (1 + 0.3 * clamp(inp.brake, 0, 1));
      const aBase = P.latMax * surf * (1 + clamp(D * bank, -0.15, 0.35) * 1.8) * P.driftLat;
      const aLat = aBase * arc;
      let phi = Math.atan2(this.vx, this.vz);
      let wPath = (D * aLat) / Math.max(V0, 6);
      const curv = track.curv[this.pos.i];
      // blend weights fade in over a curvature band instead of switching at a threshold (no kinks)
      const inCorner = smoothstep(1 / 3000, 1 / 1000, D * curv);
      const onStraight = 1 - smoothstep(1 / 3000, 1 / 1000, Math.abs(curv));
      if (inCorner > 0) {
        // drift assist: in a corner turning the same way the slide follows the road's own curvature,
        // a little tighter while the turn is held, wider when released, limited by what the tyres can do
        const k = (c >= 0 ? lerp(0.92, 1.06, c) : lerp(0.92, 0.6, -c)) * (1 + 0.15 * clamp(inp.brake, 0, 1));
        const cap = aBase / Math.max(V0, 6);
        wPath = lerp(wPath, clamp(curv * V0 * k, -cap, cap), 0.78 * inCorner);
      }
      if (onStraight > 0) {
        // straight: the slide relaxes unless it is being held in, and ends on its own
        wPath *= lerp(1, lerp(0.35, 1, Math.max(0, c)), onStraight);
      }
      if (D * curv > 1 / 1500) this.straightTime = 0;
      else if (Math.abs(curv) < 1 / 1500) this.straightTime = c <= 0.2 ? this.straightTime + dt : 0;
      // the path's turn rate eases toward its target rather than jumping with every steering change
      this.driftW += (wPath - this.driftW) * (1 - Math.exp(-7 * dt));
      phi += this.driftW * dt;
      const betaT = D * (c >= 0 ? lerp(P.driftAngle * 0.62, P.driftAngle, c) : lerp(P.driftAngle * 0.62, 9, -c)) * DEG;
      // the nose swings out quickly at entry, but ramps in over ~0.12 s instead of kicking in one frame
      const rate = this.driftTime < 0.3 ? 7 * smoothstep(0, 0.12, this.driftTime) + 0.5 : 4.5;
      this.slip += (betaT - this.slip) * (1 - Math.exp(-rate * dt));
      const newH = phi + this.slip;
      this.yawRate = wrapAngle(newH - h) / dt;
      h = newH;
      let V = V0;
      V += (force * Math.cos(this.slip) * 0.92 - drag - brakeF) * dt;
      V -= P.driftScrub * Math.pow(Math.sin(Math.abs(this.slip)), 2) * V * 0.5 * dt;
      V = Math.max(0, V);
      this.vx = Math.sin(phi) * V;
      this.vz = Math.cos(phi) * V;
      this.latAccel = -aLat * D * 0.6;
      // exit conditions
      if (c < -0.45) this.counterTime += dt;
      else this.counterTime = 0;
      if (!inp.drift && Math.abs(this.steer) < 0.22) this.releaseTime += dt;
      else this.releaseTime = 0;
      if (inp.drift && c < -0.78 && this.driftTime > 0.3) {
        // flick into the opposite drift
        this.driftDir = -D;
        this.driftTime = 0;
        this.counterTime = 0;
      } else if ((!inp.drift && this.counterTime > 0.12) || this.releaseTime > 0.22 || V < 11 || this.driftTrouble > 0.2 || this.straightTime > 0.6) {
        if (this.driftTrouble > 0.2 || this.straightTime > 0.6) this.driftLock = true;
        this.endDrift();
      }
      this.skid = clamp(Math.abs(this.slip) / 0.4, 0.35, 1) * Math.min(1, V / 18);
    } else {
      // ---------------------------------------------------------- grip mode
      const v = Math.max(speed, 0.001);
      const yawKin = (steerSpeed(v) * Math.tan(MAX_STEER * P.steer)) / WHEELBASE;
      const yawGrip = latMax / v;
      const yawMax = Math.min(yawKin, yawGrip * GRIP_YAW);
      let yawT = -this.steer * yawMax;
      if (vF < -0.5) yawT = this.steer * Math.min(yawKin, 1.2);
      this.yawRate += (yawT - this.yawRate) * (1 - Math.exp(-11 * dt));
      h += this.yawRate * dt;
      if (this.postDrift > 0 && speed > 3) {
        // coming out of a slide the nose swings back in line with the direction of travel
        const resid = wrapAngle(h - Math.atan2(this.vx, this.vz));
        h -= resid * (1 - Math.exp(-5.5 * dt));
      }
      fx = Math.sin(h);
      fz = Math.cos(h);
      const rx = -fz;
      const rz = fx;
      vF = this.vx * fx + this.vz * fz;
      let vL = this.vx * rx + this.vz * rz;
      const before = Math.hypot(vF, vL);
      let grip = P.grip * surf;
      if (this.postDrift > 0) {
        grip *= lerp(1, 0.25, this.postDrift / 0.5);
        this.postDrift -= dt;
      }
      vL *= Math.exp(-grip * dt);
      // arcade momentum: give back half the speed scrubbed by sliding
      const after = Math.hypot(vF, vL);
      if (after > 0.01 && before > after) {
        const k = (after + (before - after) * 0.5) / after;
        vF *= k;
        vL *= k;
      }
      // longitudinal
      vF += (force - drag) * dt;
      if (brakeF > 0) vF = Math.max(0, vF - brakeF * dt);
      if (vF < -9) vF = -9;
      this.vx = fx * vF + rx * vL;
      this.vz = fz * vF + rz * vL;
      this.latAccel = this.yawRate * vF;
      this.slip = Math.atan2(vL, Math.max(1, Math.abs(vF)));
      let sk = 0;
      if (Math.abs(vL) > 2.2) sk = Math.min(1, (Math.abs(vL) - 2.2) / 5);
      if (brakeF > 0 && vF > 15) sk = Math.max(sk, inp.brake * 0.7);
      if (this.wheelspin > 0) sk = Math.max(sk, 0.6);
      if (this.gear === 1 && inp.throttle > 0.9 && vF < 9 && vF > 0.5) sk = Math.max(sk, 0.35);
      this.skid = sk;
    }
    this.heading = wrapAngle(h);

    // ---------------------------------------------------------- integrate
    const ox = this.x;
    const oz = this.z;
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // ---------------------------------------------------------- track contact
    track.project(this.x, this.z, this.hint, this.pos);
    this.hint = this.pos.i;
    const tp = this.pos;
    const ad = Math.abs(tp.d);
    this.offroad = smoothstep(tp.hw + 0.5, tp.hw + 2.0, ad) * (track.def.kerbs ? 1 : 1);
    this.kerb = track.def.kerbs && ad > tp.hw - 0.3 && ad < tp.hw + 1.4 && Math.abs(track.curv[tp.i]) > 1 / 260 ? 1 : 0;
    // walls
    this.wallContact = 0;
    const lim = tp.d < 0 ? tp.hw + tp.vl - HALF_W : tp.hw + tp.vr - HALF_W;
    if (ad > lim) {
      const side = Math.sign(tp.d);
      const nx = tp.rx * side;
      const nz = tp.rz * side;
      const pen = ad - lim;
      this.x -= nx * pen;
      this.z -= nz * pen;
      const vn = this.vx * nx + this.vz * nz;
      this.wallContact = 1;
      if (vn > 0) {
        const sp0 = Math.hypot(this.vx, this.vz);
        // kill the normal component with a small bounce; glancing hits keep most of the speed
        this.vx -= nx * vn * 1.25;
        this.vz -= nz * vn * 1.25;
        // real impacts cost a little extra; a car merely scraping along the wall is not held back
        const loss = clamp(0.03 * smoothstep(0.8, 3.5, vn) + vn * 0.0075, 0, 0.28);
        this.vx *= 1 - loss;
        this.vz *= 1 - loss;
        // steer the car back toward the track direction (forgiving)
        // only while the nose points into the wall: never undo the player steering away from it
        const noseIn = Math.sin(this.heading) * nx + Math.cos(this.heading) * nz;
        if (noseIn > 0) {
          const trackH = Math.atan2(tp.tx, tp.tz);
          const fwdDot = Math.cos(wrapAngle(this.heading - trackH));
          const goal = fwdDot >= 0 ? trackH : trackH + Math.PI;
          this.heading = wrapAngle(this.heading + wrapAngle(goal - this.heading) * clamp(vn * 0.05, 0.05, 0.4));
        }
        // damp yaw that turns the nose further into the wall; keep yaw that turns it away
        const yawInto = this.yawRate * (Math.cos(this.heading) * nx - Math.sin(this.heading) * nz);
        if (yawInto > 0) this.yawRate *= 0.5;
        if (vn > this.impact) {
          this.impact = vn;
          this.impactX = this.x + nx * HALF_W;
          this.impactZ = this.z + nz * HALF_W;
        }
        if (this.drift && vn > 2.5) this.endDrift();
        void sp0;
      }
      track.project(this.x, this.z, this.hint, this.pos);
    }
    this.y = this.pos.y;
    this.distStep = Math.hypot(this.x - ox, this.z - oz) * Math.sign(vF || 1);
    if (this.drift && (this.wallContact > 0 || this.offroad > 0.6)) this.driftTrouble += dt;
    else this.driftTrouble = Math.max(0, this.driftTrouble - dt * 2);

    // ---------------------------------------------------------- rpm & visuals
    const eRf = this.shiftTimer > 0 ? rfRaw * 0.8 : rfRaw;
    let rpmT = eng.idle + clamp(eRf, 0, 1.02) * (eng.redline - eng.idle);
    if (this.gear === 1 && vF < 6) rpmT = Math.max(rpmT, eng.idle + inp.throttle * (eng.redline - eng.idle) * 0.55);
    if (this.limiter) rpmT = eng.redline - Math.random() * 400;
    this.rpm += (rpmT - this.rpm) * (1 - Math.exp(-18 * dt));
    const longAcc = (vF - this.lastVF) / dt;
    this.lastVF = vF;
    this.roll += (clamp(this.latAccel * 0.0065, -0.09, 0.09) - this.roll) * (1 - Math.exp(-6 * dt));
    this.pitch += (clamp(-longAcc * 0.0035, -0.05, 0.06) - this.pitch) * (1 - Math.exp(-6 * dt));
  }

  // ---------------------------------------------------------------- online puppet
  /** Jump straight to a snapshot (first contact, or after a big correction). */
  snapTo(t: PuppetTarget, track: Track): void {
    this.x = this.prevX = t.x;
    this.z = this.prevZ = t.z;
    this.heading = this.prevHeading = t.h;
    this.vx = t.vx;
    this.vz = t.vz;
    track.project(this.x, this.z, -1, this.pos);
    this.hint = this.pos.i;
    this.y = this.prevY = this.pos.y;
  }

  /**
   * Move a remote car for one fixed step: dead-reckon the last snapshot forward to "now"
   * and glide toward that prediction, so the car keeps moving smoothly between packets.
   */
  puppet(dt: number, track: Track, t: PuppetTarget, now: number): void {
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevZ = this.z;
    this.prevHeading = this.heading;
    const since = now - t.recv + t.age;
    const stale = since > PUPPET_MAX_AHEAD;
    const el = Math.min(since, PUPPET_MAX_AHEAD);
    const tx = t.x + t.vx * el;
    const tz = t.z + t.vz * el;
    const th = t.h + t.yaw * el;
    const ex = tx - this.x;
    const ez = tz - this.z;
    if (ex * ex + ez * ez > 15 * 15) {
      this.snapTo({ ...t, x: tx, z: tz, h: th }, track);
    } else {
      const k = 1 - Math.exp(-9 * dt);
      const vx = stale ? 0 : t.vx;
      const vz = stale ? 0 : t.vz;
      this.x += vx * dt + ex * k;
      this.z += vz * dt + ez * k;
      this.heading = wrapAngle(this.heading + (stale ? 0 : t.yaw * dt) + wrapAngle(th - this.heading) * k);
      track.project(this.x, this.z, this.hint, this.pos);
      this.hint = this.pos.i;
      this.y = this.pos.y;
    }
    const lastVF = this.forwardSpeed;
    this.vx = stale ? t.vx * 0.5 : t.vx;
    this.vz = stale ? t.vz * 0.5 : t.vz;
    this.yawRate = t.yaw;
    this.steer = t.steer;
    this.slip = t.slip;
    this.drift = t.drift;
    this.skid = t.skid;
    this.rpm = t.rpm;
    this.rpmFrac = t.rpmFrac;
    this.gear = t.gear;
    this.frozen = t.frozen;
    this.wallContact = t.wall ? 1 : 0;
    const ad = Math.abs(this.pos.d);
    this.offroad = smoothstep(this.pos.hw + 0.5, this.pos.hw + 2.0, ad);
    this.kerb = track.def.kerbs && ad > this.pos.hw - 0.3 && ad < this.pos.hw + 1.4 && Math.abs(track.curv[this.pos.i]) > 1 / 260 ? 1 : 0;
    // body roll / pitch from what the car is doing
    const vF = this.forwardSpeed;
    this.latAccel = this.yawRate * vF;
    const longAcc = (vF - lastVF) / dt;
    this.roll += (clamp(this.latAccel * 0.0065, -0.09, 0.09) - this.roll) * (1 - Math.exp(-6 * dt));
    this.pitch += (clamp(-longAcc * 0.0035, -0.05, 0.06) - this.pitch) * (1 - Math.exp(-6 * dt));
  }

  /** A remote car that has not been heard from yet stays put. */
  hold(): void {
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevZ = this.z;
    this.prevHeading = this.heading;
  }

  endDrift(): void {
    if (!this.drift) return;
    this.drift = false;
    this.driftTrouble = 0;
    this.postDrift = 0.5;
    this.driftEnded = this.driftTime;
  }

  /** Called at the moment of GO: rewards a good launch, punishes over-revving. */
  launch(): 'great' | 'spin' | 'ok' {
    const rf = this.rpmFrac;
    this.frozen = false;
    if (rf > 0.55 && rf < 0.86) {
      this.launchBoost = 1;
      return 'great';
    }
    if (rf >= 0.86) {
      this.wheelspin = 0.9;
      return 'spin';
    }
    return 'ok';
  }
}
