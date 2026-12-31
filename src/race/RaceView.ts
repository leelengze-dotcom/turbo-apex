import * as THREE from 'three';
import { CarAudio } from '../audio/CarAudio';
import type { Game } from '../core/Game';
import { clamp } from '../core/math';
import { Hud } from '../ui/Hud';
import type { CarInput } from '../vehicles/CarPhysics';
import { CameraRig } from './CameraRig';
import { Cockpit } from './Cockpit';
import type { Race, RaceCar } from './Race';

export const PHYS_DT = 1 / 120;
const TMPV = new THREE.Vector3();

/**
 * Shared presentation of a running race: fixed-step simulation, camera,
 * cockpit, world animation, rendering and the focus car's sounds.
 */
export class RaceView {
  readonly cam: CameraRig;
  readonly hud = new Hud();
  cockpit: Cockpit | null = null;
  carAudio: CarAudio | null = null;
  private acc = 0;
  private alpha = 1;
  private crowdSegs: [number, number][];

  constructor(
    readonly game: Game,
    readonly race: Race,
    public focus: RaceCar,
    withCockpit: boolean,
  ) {
    this.cam = new CameraRig(game.renderer.aspect);
    this.hud.setTrack(race.track);
    if (withCockpit) {
      this.cockpit = new Cockpit(focus.spec);
      focus.model.body.add(this.cockpit.group);
      this.cockpit.group.visible = false;
    }
    // spectators: near the start/finish area on every course
    const L = race.track.length;
    this.crowdSegs = [[L - 260, L + 220]];
  }

  setAspect(a: number): void {
    this.cam.setAspect(a);
  }

  ensureAudio(enabled: boolean): void {
    const a = this.game.audio;
    if (enabled && a && a.running && !this.carAudio) this.carAudio = new CarAudio(a, this.focus.spec.engine);
    if (!enabled && this.carAudio) {
      this.carAudio.stop();
      this.carAudio = null;
    }
  }

  /** Run fixed physics steps for this frame's dt. */
  simulate(dt: number, input: CarInput | null): void {
    this.acc += dt;
    let n = 0;
    while (this.acc >= PHYS_DT && n < 24) {
      this.race.fixedUpdate(PHYS_DT, input);
      this.acc -= PHYS_DT;
      n++;
    }
    if (n === 24) this.acc = 0;
    this.alpha = this.acc / PHYS_DT;
  }

  /** Interpolate visuals, update camera, world animation and HUD timers. */
  present(dt: number): void {
    const r = this.race;
    r.syncVisuals(this.alpha, dt, this.cam.camera.position);
    this.cam.update(dt, this.focus, r.track);
    const cockpitOn = this.cam.mode === 'cockpit' && this.cam.special === 'none' && !!this.cockpit;
    if (this.cockpit) {
      this.cockpit.group.visible = cockpitOn;
      this.focus.model.setHeadGlowVisible(!cockpitOn);
      if (cockpitOn) this.cockpit.update(this.focus.phys.steer, this.focus.phys.rpmFrac, this.focus.phys.kmh, 1);
    }
    r.world.update(this.cam.camera, dt, r.headlights(this.cam.camera.position));
    this.hud.update(dt);
  }

  render(): void {
    const g = this.game.renderer;
    const scene = this.race.world.scene;
    const dc = this.game.debugCam;
    if (dc) {
      const c = this.cam.camera;
      c.position.set(dc.x, dc.y, dc.z);
      c.up.set(0, 1, 0);
      c.lookAt(dc.lx, dc.ly, dc.lz);
      c.fov = dc.fov ?? 60;
      c.updateProjectionMatrix();
      this.race.world.update(c, 0, []);
    }
    if (this.cockpit && this.cockpit.group.visible) {
      this.cockpit.placeMirror(this.focus.model.root);
      this.cockpit.group.visible = false;
      g.renderer.setRenderTarget(this.cockpit.mirrorTarget);
      g.renderer.render(scene, this.cockpit.mirrorCam);
      this.cockpit.group.visible = true;
    }
    g.renderScene(scene, this.cam.camera);
  }

  updateAudio(paused: boolean, throttle: number): void {
    const ca = this.carAudio;
    if (!ca) return;
    const me = this.focus;
    const p = me.phys;
    // nearest opponent
    let best: RaceCar | null = null;
    let bd = 60 * 60;
    for (const c of this.race.cars) {
      if (c === me) continue;
      const dx = c.phys.x - p.x;
      const dz = c.phys.z - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bd) {
        bd = d2;
        best = c;
      }
    }
    let opp = null;
    if (best) {
      const dist = Math.sqrt(bd);
      const dx = (best.phys.x - p.x) / Math.max(0.1, dist);
      const dz = (best.phys.z - p.z) / Math.max(0.1, dist);
      const closing = (p.vx - best.phys.vx) * dx + (p.vz - best.phys.vz) * dz;
      const cam = this.cam.camera;
      cam.getWorldDirection(TMPV);
      // camera right = forward x up
      const rx = -TMPV.z;
      const rz = TMPV.x;
      const rl = Math.hypot(rx, rz) || 1;
      const pan = (dx * rx + dz * rz) / rl;
      opp = { rpm: best.phys.rpm, cyl: best.spec.engine.cyl, dist, closing, pan };
    }
    const L = this.race.track.length;
    let crowd = 0;
    const s = p.pos.s;
    for (const [a, b] of this.crowdSegs) {
      for (const sv of [s, s + L]) {
        if (sv >= a && sv <= b) crowd = Math.max(crowd, 1 - Math.abs(sv - (a + b) / 2) / ((b - a) / 2));
      }
    }
    ca.update({
      rpm: p.rpm,
      rpmFrac: p.rpmFrac,
      throttle,
      speed: p.speed,
      skid: p.offroad > 0.5 ? 0 : clamp(p.skid, 0, 1),
      offroad: p.offroad,
      scrape: p.wallContact ? clamp(p.speed / 30, 0, 1) : 0,
      opp,
      crowd: clamp(crowd * 1.5, 0, 1),
      paused,
    });
  }

  dispose(): void {
    this.carAudio?.stop();
    this.carAudio = null;
    if (this.cockpit) {
      this.focus.model.body.remove(this.cockpit.group);
      this.cockpit.dispose();
    }
  }
}
