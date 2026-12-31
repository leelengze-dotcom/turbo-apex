import * as THREE from 'three';
import { clamp, lerp, wrapAngle } from '../core/math';
import type { Track } from '../track/Track';
import type { CarInput } from './CarPhysics';
import type { CarPhysics } from './CarPhysics';

export interface AIContext {
  track: Track;
  /** All cars' physics, for avoidance. */
  others: CarPhysics[];
  /** Pace multiplier from race (difficulty, rubber band). */
  pace: number;
}

const TMP = new THREE.Vector3();

export class AIDriver {
  laneBias: number;
  private avoid = 0;
  private avoidTarget = 0;
  /** Lateral give for cars running alongside. */
  private side = 0;
  private stuckTime = 0;
  private reverseTime = 0;
  private wobble: number;
  /** Some drivers powerslide the tight corners. */
  readonly drifter: boolean;

  constructor(
    public skill: number,
    seed: number,
  ) {
    this.laneBias = ((seed * 7919) % 100) / 100 - 0.5;
    this.wobble = (seed * 0.37) % 6.28;
    this.drifter = seed % 3 !== 0;
  }

  drive(dt: number, me: CarPhysics, ctx: AIContext, out: CarInput, time: number): void {
    const tr = ctx.track;
    const pos = me.pos;
    const v = me.speed;
    const n = tr.n;
    const L = tr.length;

    // ------------------------------------------------ avoidance: look for cars ahead
    let block = 0;
    let bestGap = Infinity;
    let push = 0;
    const myIdx = ctx.others.indexOf(me);
    for (let oi = 0; oi < ctx.others.length; oi++) {
      const o = ctx.others[oi];
      if (o === me) continue;
      let ds = o.pos.s - pos.s;
      if (ds < -L / 2) ds += L;
      if (ds > L / 2) ds -= L;
      // alongside: leave a car's width of daylight instead of squeezing onto the same line
      if (Math.abs(ds) < 6) {
        const gap = pos.d - o.pos.d;
        const need = 3.3 - Math.abs(gap);
        if (need > 0) push += (Math.sign(gap) || (myIdx < oi ? -1 : 1)) * need * (1 - Math.abs(ds) / 6);
      }
      if (ds < -3 || ds > 26) continue;
      const dd = o.pos.d - (pos.d + this.avoid * 0);
      if (Math.abs(dd) < 2.6 && ds < bestGap) {
        // only if we are faster or very close
        const closing = v - o.speed;
        if (closing > -1 || ds < 8) {
          bestGap = ds;
          block = o.pos.d;
        }
      }
    }
    if (bestGap < Infinity) {
      const hw = pos.hw;
      const roomL = block - -hw;
      const roomR = hw - block;
      this.avoidTarget = roomR > roomL ? block + 3.2 - (tr.line[pos.i] ?? 0) : block - 3.2 - (tr.line[pos.i] ?? 0);
    } else {
      this.avoidTarget *= Math.exp(-0.8 * dt);
    }
    this.avoid += (this.avoidTarget - this.avoid) * (1 - Math.exp(-2.5 * dt));
    this.side += (clamp(push * 1.4, -3.5, 3.5) - this.side) * (1 - Math.exp(-5 * dt));

    // ------------------------------------------------ target point on racing line
    const look = 6 + v * 0.42;
    const sT = pos.s + look;
    const iT = tr.indexAt(sT);
    const hwT = tr.hw[iT];
    let off = tr.line[iT] + this.laneBias * 2.2 + this.avoid + this.side + Math.sin(time * 0.3 + this.wobble) * 0.6;
    off = clamp(off, -hwT + 1.6, hwT - 1.6);
    tr.pointAt(sT, off, TMP);
    const tdx = TMP.x - me.x;
    const tdz = TMP.z - me.z;
    const desired = Math.atan2(tdx, tdz);
    const err = wrapAngle(desired - me.heading);
    // pure pursuit: the arc through the target point needs yaw = v * 2 sin(err) / distance.
    // The physics turns the wheel into a share of the grip-limited yaw, so ask for that share.
    const ld = Math.max(5, Math.hypot(tdx, tdz));
    const yawNeed = (Math.max(v, 3) * 2 * Math.sin(err)) / ld;
    const yawCap = me.maxYawRate(Math.sign(err) || 1);
    out.steer = clamp(-(yawNeed / yawCap) * 1.12 - err * 0.5 + (me.yawRate / yawCap) * 0.05, -1, 1);

    // ------------------------------------------------ corner ahead: tight enough to slide?
    const iAhead = tr.indexAt(pos.s + 10 + v * 0.55);
    const kAhead = tr.curv[iAhead];
    const tight = this.drifter && Math.abs(kAhead) > 1 / 80;

    // ------------------------------------------------ speed control
    const grip = Math.sqrt(me.p.latMax / 24);
    let vLim = Infinity;
    for (let k = 0; k <= 6; k += 2) vLim = Math.min(vLim, tr.speedLimit[(pos.i + k) % n]);
    vLim = vLim * grip * this.skill * ctx.pace;
    // a slide carries a little more speed through hairpins
    if (this.drifter && (me.drift || tight)) vLim *= 1.07;
    vLim = Math.min(vLim, (me.p.topSpeed / 3.6) * 1.02);
    if (v < vLim - 0.6) {
      out.throttle = 1;
      out.brake = 0;
    } else if (v > vLim + 2.5) {
      out.throttle = 0;
      out.brake = clamp((v - vLim) / 9, 0.25, 1);
    } else {
      out.throttle = lerp(0.6, 0.2, clamp((v - vLim + 0.6) / 3, 0, 1));
      out.brake = 0;
    }
    // close behind someone in the same lane: lift a bit
    if (bestGap < 7 && Math.abs(block - pos.d) < 1.8) out.throttle *= 0.6;
    out.drift = false;
    out.noTapDrift = true;

    // ------------------------------------------------ powerslides
    if (me.drift) {
      const D = me.driftDir;
      const curvHere = tr.curv[pos.i];
      const phi = Math.atan2(me.vx, me.vz);
      const errV = wrapAngle(desired - phi);
      if (Math.abs(errV) > 1.1) {
        // lost it: let go and recover
        out.steer = 0;
      } else if (D * curvHere > 1 / 500 || D * kAhead > 1 / 500) {
        // hold the slide; steer by where the car is going, not where it points
        const c = clamp(0.3 + errV * D * 4, -0.7, 1);
        out.steer = -c * D;
        out.drift = true;
        out.throttle = Math.max(out.throttle, 0.8);
      } else {
        // corner done: straighten up and drive out
        out.steer = clamp(-errV * 1.5, -0.2, 0.2);
      }
    } else if (tight && v > 19 && me.speed > 0 && Math.sign(-out.steer) === Math.sign(kAhead) && Math.abs(out.steer) > 0.35) {
      out.drift = true;
    }

    // ------------------------------------------------ unstick
    if (v < 2 && !me.frozen) this.stuckTime += dt;
    else this.stuckTime = 0;
    if (this.stuckTime > 1.5) {
      this.reverseTime = 1.0;
      this.stuckTime = 0;
    }
    if (this.reverseTime > 0) {
      this.reverseTime -= dt;
      out.throttle = 0;
      out.brake = 1;
      out.steer = -out.steer;
    }
  }
}
