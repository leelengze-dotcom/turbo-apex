import * as THREE from 'three';
import { clamp, lerp, mulberry32, wrapAngle } from '../core/math';
import { Particles } from '../render/Particles';
import { SkidMarks } from '../render/SkidMarks';
import type { World } from '../track/World';
import { AIDriver } from '../vehicles/AIDriver';
import { CarModel } from '../vehicles/CarModel';
import { CarPhysics, type CarInput, newInput, type PuppetTarget } from '../vehicles/CarPhysics';
import { CARS, type CarSpec, type Paint } from '../vehicles/CarSpecs';

export type RacePhase = 'intro' | 'countdown' | 'racing' | 'finished' | 'timeup';

export type RaceEvent =
  | { type: 'countdown'; n: number }
  | { type: 'go' }
  | { type: 'launch'; result: 'great' | 'spin' | 'ok' }
  | { type: 'checkpoint'; extend: number }
  | { type: 'lap'; lap: number; time: number; best: boolean }
  | { type: 'finalLap' }
  | { type: 'finish'; place: number }
  | { type: 'timeup' }
  | { type: 'position'; from: number; to: number }
  | { type: 'impact'; strength: number; player: boolean; x: number; y: number; z: number }
  | { type: 'shift'; dir: number }
  | { type: 'drift'; time: number }
  | { type: 'hurry' };

export interface RaceCar {
  idx: number;
  spec: CarSpec;
  paint: Paint;
  num: number;
  phys: CarPhysics;
  model: CarModel;
  input: CarInput;
  ai: AIDriver | null;
  /** The local player's car. */
  isPlayer: boolean;
  /** Driven by a person (the local player or, online, the rival). */
  human: boolean;
  /** Online: simulated on the other computer, shown here from its snapshots. */
  remote: boolean;
  net: PuppetTarget | null;
  progress: number;
  lastS: number;
  gate: number;
  laps: number;
  lapStart: number;
  lapTimes: number[];
  finished: boolean;
  finishTime: number;
  place: number;
  wrongWay: number;
  skidPrev: (THREE.Vector3 | null)[];
  emitAcc: number;
}

export interface CarSetup {
  spec: CarSpec;
  paint: Paint;
  manual: boolean;
}

export interface RaceOptions {
  demo: boolean;
  player?: CarSetup;
  difficulty: 0 | 1 | 2;
  seed?: number;
  /**
   * Online VS: both computers build the same field from the same seed. The host's car is
   * slot 6 and the guest's slot 7; the host simulates the six AI cars, each side its own car.
   */
  online?: { role: 'host' | 'guest'; host: CarSetup; guest: CarSetup };
}

/** Slot numbers of the two people in an online race. */
export const HOST_SLOT = 6;
export const GUEST_SLOT = 7;
// snapshot flag bits
const F_DRIFT = 1;
const F_BRAKE = 2;
const F_GAS = 4;
const F_DONE = 8;
const F_FROZEN = 16;
const F_WALL = 32;

const DIFF_TIME = [1.15, 1.0, 0.88];
const DIFF_PACE = [0.9, 0.985, 1.04];
const TMP = new THREE.Vector3();
const UP = new THREE.Vector3();
const FWD = new THREE.Vector3();
const XAX = new THREE.Vector3();
const MAT = new THREE.Matrix4();

export class Race {
  readonly cars: RaceCar[] = [];
  readonly player: RaceCar | null = null;
  /** Online: the other person's car. */
  readonly rival: RaceCar | null = null;
  readonly events: RaceEvent[] = [];
  readonly particles: Particles;
  readonly skids: SkidMarks;
  phase: RacePhase = 'intro';
  phaseTime = 0;
  raceTime = 0;
  timeLeft: number;
  readonly laps: number;
  readonly gates: number[];
  private ncp: number;
  private rnd: () => number;
  private finishOrder = 0;
  private lastPlayerPos = 8;
  private hurryWarned = false;
  bestLap = Infinity;
  continues = 0;
  /** Testing aid: the player's car is driven by its AIDriver. */
  autopilot = false;
  totalTimeOver = 0;
  private time = 0;
  readonly world: World;

  constructor(world: World, readonly opts: RaceOptions) {
    this.world = world;
    const def = world.def;
    const tr = world.track;
    this.rnd = mulberry32(opts.seed ?? (Date.now() & 0xffff));
    this.laps = def.laps;
    this.ncp = def.checkpoints.length;
    this.gates = [];
    this.timeLeft = def.time.initial * DIFF_TIME[opts.difficulty];
    for (let lap = 0; lap < this.laps; lap++) {
      for (const cp of def.checkpoints) this.gates.push(lap * tr.length + cp * tr.length);
      this.gates.push((lap + 1) * tr.length);
    }
    this.particles = new Particles(world.night);
    this.skids = new SkidMarks();
    world.scene.add(this.particles.points, this.skids.mesh);

    // field: 7 AI + player (or 8 AI in demo; online 6 AI + 2 people)
    const specs = [...CARS];
    const order: CarSpec[] = [];
    for (let k = 0; k < 8; k++) order.push(specs[(k + ((this.rnd() * 5) | 0)) % specs.length]);
    const nums = new Set<number>();
    const total = 8;
    const on = opts.online;
    const mySlot = on ? (on.role === 'host' ? HOST_SLOT : GUEST_SLOT) : total - 1;
    for (let slot = 0; slot < total; slot++) {
      // the random stream must be consumed the same way on both computers: it depends on
      // which slots hold people, never on which of them is local
      const human = on ? slot === HOST_SLOT || slot === GUEST_SLOT : !opts.demo && slot === total - 1 && !!opts.player;
      const isPlayer = human && slot === mySlot;
      const setup: CarSetup | null = on ? (slot === HOST_SLOT ? on.host : slot === GUEST_SLOT ? on.guest : null) : isPlayer ? opts.player! : null;
      const spec = setup ? setup.spec : order[slot];
      const paint = setup ? setup.paint : spec.paints[(this.rnd() * spec.paints.length) | 0];
      let num = human ? (on && slot === GUEST_SLOT ? 8 : 7) : 2 + ((this.rnd() * 97) | 0);
      while (nums.has(num) || (!human && (num === 7 || num === 8))) num = 2 + ((this.rnd() * 97) | 0);
      nums.add(num);
      const phys = new CarPhysics(spec);
      phys.manual = isPlayer && setup ? setup.manual : false;
      // online: the guest sees the AI field and the host through snapshots; the host sees the guest that way
      const remote = !!on && (on.role === 'guest' ? slot !== GUEST_SLOT : slot === GUEST_SLOT);
      const row = Math.floor(slot / 2);
      const col = slot % 2;
      const s = tr.length - def.gridBack - row * 10 - col * 5;
      const d = (col === 0 ? -1 : 1) * tr.hw[0] * 0.33;
      phys.place(tr, s, d);
      phys.frozen = true;
      const model = new CarModel(spec, paint, num, world.envMap, world.night);
      world.scene.add(model.root);
      const skill = human ? 1 : lerp(0.955, 1.0, slot / 7) * (0.99 + this.rnd() * 0.02);
      const car: RaceCar = {
        idx: slot,
        spec,
        paint,
        num,
        phys,
        model,
        input: newInput(),
        ai: human ? null : new AIDriver(skill, slot + 3),
        isPlayer,
        human,
        remote,
        net: null,
        progress: s - tr.length,
        lastS: s,
        gate: 0,
        laps: 0,
        lapStart: 0,
        lapTimes: [],
        finished: false,
        finishTime: 0,
        place: 0,
        wrongWay: 0,
        skidPrev: [null, null],
        emitAcc: 0,
      };
      this.cars.push(car);
      if (isPlayer) (this as { player: RaceCar | null }).player = car;
      else if (human) (this as { rival: RaceCar | null }).rival = car;
    }
    this.syncVisuals(1, 0);
  }

  get track() {
    return this.world.track;
  }

  /** 1-based position of a car. */
  positionOf(car: RaceCar): number {
    return car.place;
  }

  private emit(e: RaceEvent): void {
    this.events.push(e);
  }

  /** Start the countdown immediately (skips intro). */
  startCountdown(): void {
    this.phase = 'countdown';
    this.phaseTime = 0;
  }

  continueRace(): void {
    if (this.phase !== 'timeup') return;
    this.continues++;
    this.timeLeft = this.world.def.time.initial * DIFF_TIME[this.opts.difficulty];
    this.phase = 'racing';
    this.hurryWarned = false;
  }

  fixedUpdate(dt: number, playerInput: CarInput | null): void {
    this.time += dt;
    this.phaseTime += dt;
    const tr = this.track;
    // ---------------------------------------------------------- phases
    if (this.phase === 'intro') {
      for (const c of this.cars) c.phys.frozen = true;
    } else if (this.phase === 'countdown') {
      const before = Math.ceil(3 - (this.phaseTime - dt));
      const now = Math.ceil(3 - this.phaseTime);
      if (this.phaseTime - dt <= 0 || before !== now) {
        if (now >= 1 && now <= 3) {
          this.emit({ type: 'countdown', n: now });
          this.world.setStartLights(4 - now);
        }
      }
      if (this.phaseTime >= 3) {
        this.phase = 'racing';
        this.phaseTime = 0;
        this.world.setStartLights(4);
        this.emit({ type: 'go' });
        for (const c of this.cars) {
          const r = c.phys.launch();
          if (c.isPlayer) this.emit({ type: 'launch', result: r });
        }
      }
    } else if (this.phase === 'racing' || this.phase === 'finished' || this.phase === 'timeup') {
      this.raceTime += dt;
      if (this.phase === 'racing' && this.player && !this.player.finished && !this.opts.demo && !this.opts.online) {
        this.timeLeft -= dt;
        if (this.timeLeft <= 10 && !this.hurryWarned) {
          this.hurryWarned = true;
          this.emit({ type: 'hurry' });
        }
        if (this.timeLeft <= 0) {
          this.timeLeft = 0;
          this.phase = 'timeup';
          this.phaseTime = 0;
          this.emit({ type: 'timeup' });
        }
      }
    }

    // ---------------------------------------------------------- inputs
    const others = this.cars.map((c) => c.phys);
    // online the AI pace follows whichever person is ahead
    const rv = this.rival;
    const pl = rv && this.player && rv.progress > this.player.progress ? rv : this.player;
    for (const c of this.cars) {
      if (c.remote) continue;
      if (c.ai && (!c.isPlayer || c.finished || this.autopilot)) {
        let pace = this.world.def.aiPace * DIFF_PACE[this.opts.difficulty];
        if (pl && !this.opts.demo && !c.human) {
          const gap = c.progress - pl.progress;
          pace *= 1 - clamp((gap - 50) / 700, 0, 0.09) + clamp((-gap - 90) / 900, 0, 0.06);
          c.phys.catchup = 1 + clamp((-gap - 150) / 1500, 0, 0.04);
        }
        if (c.finished) pace *= 0.8;
        c.ai.drive(dt, c.phys, { track: tr, others, pace }, c.input, this.time);
      } else if (c.isPlayer) {
        if (this.phase === 'timeup' || !playerInput) {
          c.input.throttle = 0;
          c.input.brake = this.phase === 'timeup' ? 0.25 : 0;
          c.input.steer = playerInput ? playerInput.steer : 0;
          c.input.drift = false;
        } else {
          c.input.throttle = playerInput.throttle;
          c.input.brake = playerInput.brake;
          c.input.steer = playerInput.steer;
          c.input.drift = playerInput.drift;
          if (playerInput.shiftUp) c.input.shiftUp = true;
          if (playerInput.shiftDown) c.input.shiftDown = true;
          playerInput.shiftUp = false;
          playerInput.shiftDown = false;
        }
      }
    }

    // ---------------------------------------------------------- physics
    for (const c of this.cars) {
      if (c.remote) {
        if (c.net) c.phys.puppet(dt, tr, c.net, this.time);
        else c.phys.hold();
        continue;
      }
      c.phys.step(dt, c.input, tr);
      if (c.phys.shiftEvent && c.isPlayer) this.emit({ type: 'shift', dir: c.phys.shiftEvent });
      c.phys.shiftEvent = 0;
      if (c.phys.driftEnded > 0) {
        if (c.isPlayer && c.phys.driftEnded > 1.6) this.emit({ type: 'drift', time: c.phys.driftEnded });
        c.phys.driftEnded = 0;
      }
    }
    this.collide();
    this.slipstream(dt);

    // ---------------------------------------------------------- progress, laps, positions
    const L = tr.length;
    for (const c of this.cars) {
      const s = c.phys.pos.s;
      let ds = s - c.lastS;
      if (ds < -L / 2) ds += L;
      if (ds > L / 2) ds -= L;
      c.progress += ds;
      c.lastS = s;
      // wrong way
      const tangDot = c.phys.vx * c.phys.pos.tx + c.phys.vz * c.phys.pos.tz;
      c.wrongWay = tangDot < -3 ? c.wrongWay + dt : Math.max(0, c.wrongWay - dt * 2);
      if (this.phase === 'intro' || this.phase === 'countdown') continue;
      if (c.remote) {
        // laps and the finish come from the owner's snapshots; just keep the gate index in step
        while (c.gate <= this.gates.length && c.progress >= this.gateValue(c.gate)) c.gate++;
        continue;
      }
      // gates
      while (!c.finished && c.gate <= this.gates.length && c.progress >= this.gateValue(c.gate)) {
        this.passGate(c, c.gate);
        c.gate++;
      }
    }
    this.rank();
  }

  private gateValue(g: number): number {
    return g === 0 ? 0 : this.gates[g - 1];
  }

  private passGate(c: RaceCar, g: number): void {
    if (g === 0) {
      c.lapStart = this.raceTime;
      return;
    }
    const k = (g - 1) % (this.ncp + 1);
    const ext = this.world.def.time.extend;
    if (k < this.ncp) {
      if (c.isPlayer && this.phase === 'racing' && !this.opts.online) {
        const add = ext[k] * DIFF_TIME[this.opts.difficulty];
        this.timeLeft += add;
        this.hurryWarned = this.timeLeft <= 10;
        this.emit({ type: 'checkpoint', extend: Math.round(add) });
      }
      return;
    }
    // line crossing: lap complete
    c.laps++;
    const lapTime = this.raceTime - c.lapStart;
    c.lapTimes.push(lapTime);
    c.lapStart = this.raceTime;
    if (c.laps >= this.laps) {
      c.finished = true;
      c.finishTime = this.raceTime;
      this.finishOrder++;
      c.place = this.opts.online ? 1 + this.cars.filter((o) => o !== c && o.finished && o.finishTime <= c.finishTime).length : this.finishOrder;
      if (c.isPlayer) {
        if (lapTime < this.bestLap) this.bestLap = lapTime;
        this.phase = 'finished';
        this.phaseTime = 0;
        c.ai = new AIDriver(0.85, 99);
        c.phys.manual = false;
        this.emit({ type: 'finish', place: c.place });
      }
      return;
    }
    if (c.isPlayer) {
      const best = lapTime < this.bestLap;
      if (best) this.bestLap = lapTime;
      if (this.phase === 'racing' && !this.opts.online) {
        const add = ext[ext.length - 1] * DIFF_TIME[this.opts.difficulty];
        this.timeLeft += add;
        this.hurryWarned = this.timeLeft <= 10;
        this.emit({ type: 'checkpoint', extend: Math.round(add) });
      }
      this.emit({ type: 'lap', lap: c.laps, time: lapTime, best });
      if (c.laps === this.laps - 1) this.emit({ type: 'finalLap' });
    }
  }

  private rank(): void {
    const sorted = [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    // online a rival's finish can arrive a moment late, so finished cars are re-ordered by time too
    sorted.forEach((c, i) => {
      if (!c.finished || this.opts.online) c.place = i + 1;
    });
    if (this.player && !this.opts.demo && this.phase === 'racing') {
      const p = this.player.place;
      if (p !== this.lastPlayerPos) {
        this.emit({ type: 'position', from: this.lastPlayerPos, to: p });
        this.lastPlayerPos = p;
      }
    }
  }

  private collide(): void {
    const R = 1.0;
    const OFF = 1.2;
    const cars = this.cars;
    for (let i = 0; i < cars.length; i++) {
      const a = cars[i].phys;
      for (let j = i + 1; j < cars.length; j++) {
        if (cars[i].remote && cars[j].remote) continue;
        const b = cars[j].phys;
        const dx0 = b.x - a.x;
        const dz0 = b.z - a.z;
        if (dx0 * dx0 + dz0 * dz0 > 36) continue;
        if (Math.abs(a.y - b.y) > 4) continue;
        for (const oa of [-OFF, OFF]) {
          for (const ob of [-OFF, OFF]) {
            const ax = a.x + Math.sin(a.heading) * oa;
            const az = a.z + Math.cos(a.heading) * oa;
            const bx = b.x + Math.sin(b.heading) * ob;
            const bz = b.z + Math.cos(b.heading) * ob;
            const dx = bx - ax;
            const dz = bz - az;
            const d2 = dx * dx + dz * dz;
            if (d2 >= 4 * R * R || d2 < 1e-6) continue;
            const d = Math.sqrt(d2);
            const nx = dx / d;
            const nz = dz / d;
            const pen = 2 * R - d;
            const ma = a.p.mass;
            const mb = b.p.mass;
            const wa = mb / (ma + mb);
            const wb = ma / (ma + mb);
            // online each computer moves only its own cars; the other side resolves its share
            const la = !cars[i].remote;
            const lb = !cars[j].remote;
            if (la) {
              a.x -= nx * pen * wa;
              a.z -= nz * pen * wa;
            }
            if (lb) {
              b.x += nx * pen * wb;
              b.z += nz * pen * wb;
            }
            const rel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
            if (rel < 0) {
              const e = 0.3;
              const jimp = Math.min(8, (-(1 + e) * rel) / (1 / ma + 1 / mb));
              if (la) {
                a.vx -= (nx * jimp) / ma;
                a.vz -= (nz * jimp) / ma;
                // spin a little depending on where the hit landed
                a.yawRate += -oa * 0.08 * jimp * Math.sign(nx * Math.cos(a.heading) - nz * Math.sin(a.heading));
                if (jimp > 3) a.endDrift();
              }
              if (lb) {
                b.vx += (nx * jimp) / mb;
                b.vz += (nz * jimp) / mb;
                b.yawRate += ob * 0.08 * jimp * Math.sign(nx * Math.cos(b.heading) - nz * Math.sin(b.heading));
                if (jimp > 3) b.endDrift();
              }
              const pa = cars[i].isPlayer || cars[j].isPlayer;
              if (jimp > 1.2)
                this.emit({ type: 'impact', strength: jimp, player: pa, x: (ax + bx) / 2, y: (a.y + b.y) / 2 + 0.6, z: (az + bz) / 2 });
            }
          }
        }
      }
    }
  }

  private slipstream(dt: number): void {
    const L = this.track.length;
    for (const c of this.cars) {
      let best = 0;
      for (const o of this.cars) {
        if (o === c) continue;
        let ds = o.phys.pos.s - c.phys.pos.s;
        if (ds < -L / 2) ds += L;
        if (ds > L / 2) ds -= L;
        if (ds < 4 || ds > 32) continue;
        if (Math.abs(o.phys.pos.d - c.phys.pos.d) > 2.4) continue;
        if (c.phys.speed < 25) continue;
        best = Math.max(best, 1 - (ds - 4) / 28);
      }
      c.phys.slipstream += (best - c.phys.slipstream) * (1 - Math.exp(-3 * dt));
    }
  }

  // ------------------------------------------------------------------ visuals
  /** Interpolate physics states into the car models and spawn effects. */
  syncVisuals(alpha: number, dt: number, camPos?: THREE.Vector3): void {
    for (const c of this.cars) {
      const p = c.phys;
      const m = c.model;
      const x = lerp(p.prevX, p.x, alpha);
      const y = lerp(p.prevY, p.y, alpha);
      const z = lerp(p.prevZ, p.z, alpha);
      const h = p.prevHeading + wrapAngle(p.heading - p.prevHeading) * alpha;
      // orientation: align to road surface
      const tp = p.pos;
      const cb = Math.cos(tp.bank);
      const sb = Math.sin(tp.bank);
      const rbx = tp.rx * cb;
      const rby = sb;
      const rbz = tp.rz * cb;
      // up = Rb x T
      UP.set(rby * tp.tz - rbz * tp.ty, rbz * tp.tx - rbx * tp.tz, rbx * tp.ty - rby * tp.tx).normalize();
      if (p.offroad > 0.5 || UP.y < 0.5) UP.lerp(TMP.set(0, 1, 0), 0.0).normalize();
      FWD.set(Math.sin(h), 0, Math.cos(h));
      FWD.addScaledVector(UP, -FWD.dot(UP)).normalize();
      XAX.crossVectors(UP, FWD).normalize();
      MAT.makeBasis(XAX, UP, FWD);
      m.root.quaternion.setFromRotationMatrix(MAT);
      m.root.position.set(x, y, z);
      m.body.rotation.set(p.pitch, 0, -p.roll * (c.isPlayer ? 1.0 : 0.8));
      m.body.position.y = (p.kerb > 0 || p.offroad > 0.3) && p.speed > 5 ? Math.sin(this.time * 60 + c.idx) * 0.02 : 0;
      // wheels: in a drift the fronts counter-steer toward the velocity
      let steerVis = -p.steer * 0.45;
      if (p.drift) steerVis = clamp(-p.slip * 0.9, -0.5, 0.5);
      m.animateWheels(p.forwardSpeed * dt, steerVis);
      m.setBrake(c.input.brake > 0.1 && p.forwardSpeed > 1);
      if (dt > 0) this.effects(c, dt, camPos);
    }
    if (dt > 0) this.particles.update(dt);
  }

  private effects(c: RaceCar, dt: number, camPos?: THREE.Vector3): void {
    const p = c.phys;
    const m = c.model;
    const near = !camPos || camPos.distanceToSquared(m.root.position) < 160 * 160;
    if (!near) {
      c.skidPrev[0] = c.skidPrev[1] = null;
      return;
    }
    const sp = p.speed;
    m.root.updateMatrixWorld();
    for (let w = 0; w < 2; w++) {
      const wp = m.root.localToWorld(TMP.copy(m.rearWheels[w]));
      const onRoad = p.offroad < 0.5;
      if (p.skid > 0.22 && onRoad && sp > 3) {
        const prev = c.skidPrev[w];
        if (prev) this.skids.add(prev.x, prev.y, prev.z, wp.x, wp.y, wp.z, 0.28, clamp(p.skid, 0.3, 0.85));
        c.skidPrev[w] = (prev ?? new THREE.Vector3()).copy(wp);
      } else c.skidPrev[w] = null;
      // smoke
      const rate = p.skid > 0.22 && onRoad ? p.skid * 34 : 0;
      if (rate > 0 && this.rnd() < rate * dt) {
        this.particles.emit('smoke', wp.x, wp.y + 0.3, wp.z, (this.rnd() - 0.5) * 2 - p.vx * 0.1, 0.8 + this.rnd(), (this.rnd() - 0.5) * 2 - p.vz * 0.1, 0.9, 1.1 + this.rnd() * 0.6);
      }
      if (p.offroad > 0.4 && sp > 6 && this.rnd() < Math.min(1, sp / 30) * 22 * dt) {
        this.particles.emit('dust', wp.x, wp.y + 0.3, wp.z, -p.vx * 0.15 + (this.rnd() - 0.5) * 2, 1 + this.rnd(), -p.vz * 0.15 + (this.rnd() - 0.5) * 2, 1.1, 0.9 + this.rnd() * 0.5);
      }
    }
    if (p.frozen && p.rpmFrac > 0.8 && this.rnd() < dt * 8) {
      const wp = m.root.localToWorld(TMP.copy(m.rearWheels[this.rnd() < 0.5 ? 0 : 1]));
      this.particles.emit('smoke', wp.x, wp.y + 0.2, wp.z, 0, 0.6, 0, 0.7, 0.9);
    }
    // impacts -> sparks
    if (p.impact > 0) {
      const n = Math.min(24, 4 + p.impact * 3);
      for (let k = 0; k < n; k++)
        this.particles.emit('spark', p.impactX, p.y + 0.5, p.impactZ, (this.rnd() - 0.5) * 8 + p.vx * 0.4, 2 + this.rnd() * 4, (this.rnd() - 0.5) * 8 + p.vz * 0.4, 0.18, 0.35 + this.rnd() * 0.3);
      this.emit({ type: 'impact', strength: p.impact, player: c.isPlayer, x: p.impactX, y: p.y + 0.5, z: p.impactZ });
      p.impact = 0;
    } else if (p.wallContact && sp > 8 && this.rnd() < 0.5) {
      const side = Math.sign(p.pos.d);
      const x = p.x + p.pos.rx * side * 0.95;
      const z = p.z + p.pos.rz * side * 0.95;
      this.particles.emit('spark', x, p.y + 0.4, z, p.vx * 0.5 + (this.rnd() - 0.5) * 3, 1 + this.rnd() * 2, p.vz * 0.5 + (this.rnd() - 0.5) * 3, 0.16, 0.3);
    }
    // backfire on upshift at high revs
    if (c.input.throttle < 0.1 && p.rpmFrac > 0.7 && this.rnd() < dt * 3) this.backfire(c);
  }

  backfire(c: RaceCar): void {
    const m = c.model;
    for (const ex of m.exhausts) {
      const wp = m.root.localToWorld(TMP.copy(ex));
      const bx = -Math.sin(c.phys.heading) * 3;
      const bz = -Math.cos(c.phys.heading) * 3;
      for (let k = 0; k < 3; k++) this.particles.emit('flame', wp.x, wp.y, wp.z, bx + c.phys.vx * 0.9, 0.3, bz + c.phys.vz * 0.9, 0.45 - k * 0.1, 0.12 + k * 0.03);
    }
  }

  /** Headlight sources for night lighting: player first, then nearest cars. */
  headlights(camPos: THREE.Vector3): { x: number; y: number; z: number; h: number }[] {
    const list = this.cars
      .map((c) => ({ c, d: camPos.distanceToSquared(c.model.root.position) }))
      .sort((a, b) => (a.c.isPlayer ? -1 : b.c.isPlayer ? 1 : a.d - b.d))
      .slice(0, 4);
    return list.map(({ c }) => ({ x: c.phys.x + Math.sin(c.phys.heading) * 2, y: c.phys.y + 0.7, z: c.phys.z + Math.cos(c.phys.heading) * 2, h: c.phys.heading }));
  }

  // ------------------------------------------------------------------ online
  /** Compact state of the cars this computer simulates, for the other player. */
  snapshot(): number[][] {
    const out: number[][] = [];
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    for (const c of this.cars) {
      if (c.remote) continue;
      const p = c.phys;
      const flags =
        (p.drift ? F_DRIFT : 0) |
        (c.input.brake > 0.1 ? F_BRAKE : 0) |
        (c.input.throttle > 0.1 ? F_GAS : 0) |
        (c.finished ? F_DONE : 0) |
        (p.frozen ? F_FROZEN : 0) |
        (p.wallContact ? F_WALL : 0);
      out.push([c.idx, r2(p.x), r2(p.z), r3(p.heading), r2(p.vx), r2(p.vz), r3(p.yawRate), r2(p.steer), r3(p.slip), flags, r2(p.skid), Math.round(p.rpm), r2(p.rpmFrac), p.gear, c.laps, r3(c.finishTime)]);
    }
    return out;
  }

  /** Take the other player's snapshot. `age` is how old it already is (half the round trip). */
  applySnapshot(rows: number[][], age: number): void {
    for (const row of rows) {
      const c = this.cars[row[0]];
      if (!c || !c.remote || !Array.isArray(row) || row.length < 16) continue;
      const [, x, z, h, vx, vz, yaw, steer, slip, flags, skid, rpm, rpmFrac, gear, laps, finishTime] = row;
      const first = !c.net;
      const t: PuppetTarget = c.net ?? ({} as PuppetTarget);
      Object.assign(t, { x, z, h, vx, vz, yaw, steer, slip, skid, rpm, rpmFrac, gear, recv: this.time, age });
      t.drift = !!(flags & F_DRIFT);
      t.frozen = !!(flags & F_FROZEN);
      t.wall = !!(flags & F_WALL);
      c.net = t;
      if (first) c.phys.snapTo(t, this.track);
      c.input.brake = flags & F_BRAKE ? 1 : 0;
      c.input.throttle = flags & F_GAS ? 1 : 0;
      c.laps = laps;
      if (flags & F_DONE && !c.finished) {
        c.finished = true;
        c.finishTime = finishTime;
      }
    }
  }

  /** The other player has gone: the cars it ran carry on here under AI control. */
  dropRemote(): void {
    for (const c of this.cars) {
      if (!c.remote) continue;
      c.remote = false;
      c.net = null;
      if (!c.ai) c.ai = new AIDriver(0.97, c.idx + 3);
      c.phys.frozen = this.phase === 'intro' || this.phase === 'countdown';
      c.phys.manual = false;
      while (c.gate <= this.gates.length && c.progress >= this.gateValue(c.gate)) c.gate++;
    }
  }

  /** Results table sorted by place. */
  standings(): RaceCar[] {
    return [...this.cars].sort((a, b) => a.place - b.place);
  }

  dispose(): void {
    for (const c of this.cars) {
      this.world.scene.remove(c.model.root);
      c.model.dispose();
    }
    this.world.scene.remove(this.particles.points, this.skids.mesh);
    this.world.setStartLights(0);
  }
}
