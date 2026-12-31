import * as THREE from 'three';
import { clamp, damp, dampAngle, lerp, wrapAngle } from '../core/math';
import type { Track } from '../track/Track';
import { cockpitEye } from './Cockpit';
import type { RaceCar } from './Race';

export type CamMode = 'chase' | 'near' | 'cockpit';
export type CamSpecial = 'none' | 'intro' | 'orbit' | 'tv';

const TMP = new THREE.Vector3();
const TMP2 = new THREE.Vector3();
const QB = new THREE.Quaternion();
/** Cockpit look direction in body space: straight ahead, pitched ~3 degrees down. */
const LOOK = new THREE.Vector3(0, -0.55, 10);

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  mode: CamMode = 'chase';
  special: CamSpecial = 'none';
  private yaw = 0;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private shake = 0;
  private specialTime = 0;
  private tvIndex = -1;
  private tvPos = new THREE.Vector3();
  private fresh = true;
  private eye = new THREE.Vector3();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.1, 1400);
  }

  setAspect(a: number): void {
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
  }

  cut(): void {
    this.fresh = true;
  }

  setSpecial(s: CamSpecial): void {
    if (s !== this.special) {
      this.special = s;
      this.specialTime = 0;
      this.tvIndex = -1;
      this.fresh = true;
    }
  }

  addShake(a: number): void {
    this.shake = Math.min(1.2, this.shake + a);
  }

  update(dt: number, car: RaceCar, track: Track): void {
    this.specialTime += dt;
    const root = car.model.root;
    const p = car.phys;
    const cx = root.position.x;
    const cy = root.position.y;
    const cz = root.position.z;
    const cam = this.camera;
    const kmh = p.kmh;
    let fov = 62;

    if (this.special === 'intro') {
      // swoop from in front of the car to behind it
      const t = clamp(this.specialTime / 3.2, 0, 1);
      const e = t * t * (3 - 2 * t);
      const ang = p.heading + lerp(0.15, Math.PI, e);
      const dist = lerp(16, 7.5, e);
      const hgt = lerp(7, 2.7, e);
      cam.position.set(cx + Math.sin(ang) * dist, cy + hgt, cz + Math.cos(ang) * dist);
      cam.lookAt(cx, cy + 1, cz);
      this.yaw = p.heading;
      this.pos.copy(cam.position);
      cam.fov = 60;
      cam.updateProjectionMatrix();
      this.fresh = false;
      return;
    }
    if (this.special === 'orbit') {
      const ang = p.heading + Math.PI * 0.75 + this.specialTime * 0.35;
      const dist = 9.5;
      cam.position.set(cx + Math.sin(ang) * dist, cy + 3.2, cz + Math.cos(ang) * dist);
      cam.lookAt(cx, cy + 0.8, cz);
      cam.fov = 55;
      cam.updateProjectionMatrix();
      return;
    }
    if (this.special === 'tv') {
      this.tvCam(dt, car, track);
      return;
    }

    // speed sensation
    fov = 62 + clamp((kmh - 60) / 240, 0, 1) * 16;
    this.shake = Math.max(0, this.shake - dt * 2.5);
    const rumble = (p.offroad > 0.3 ? 0.06 : 0) + (p.kerb ? 0.03 : 0);
    const sh = (this.shake * 0.35 + rumble) * Math.min(1, p.speed / 15);
    const jx = (Math.random() - 0.5) * sh;
    const jy = (Math.random() - 0.5) * sh;

    if (this.mode === 'cockpit') {
      cockpitEye(car.spec, this.eye);
      root.updateMatrixWorld();
      const body = car.model.body;
      body.updateMatrixWorld();
      const e = body.localToWorld(TMP.copy(this.eye));
      cam.position.set(e.x + jx * 0.4, e.y + jy * 0.4, e.z);
      // the driver's head is part of the body: pitch and roll with it (slightly softened)
      const f = body.localToWorld(TMP2.copy(this.eye).add(LOOK));
      body.getWorldQuaternion(QB);
      cam.up.set(0, 1, 0).applyQuaternion(QB);
      cam.lookAt(f);
      cam.up.set(0, 1, 0);
      cam.near = 0.05;
      cam.fov = 66 + clamp((kmh - 60) / 240, 0, 1) * 8;
      cam.updateProjectionMatrix();
      this.fresh = true;
      return;
    }

    cam.near = 0.1;
    const near = this.mode === 'near';
    // yaw follows heading, pulled toward the velocity direction while sliding
    // always blend toward the travel direction (0.6 when moving forward), so the view does not jump
    // when a drift starts or ends; in grip driving the two are nearly the same anyway
    const velYaw = Math.atan2(p.vx, p.vz);
    const w = 0.6 * clamp((p.forwardSpeed - 4) / 6, 0, 1);
    const target = p.heading + wrapAngle(velYaw - p.heading) * w;
    if (this.fresh) {
      this.yaw = target;
    } else this.yaw = dampAngle(this.yaw, target, near ? 8 : 6, dt);
    const dist = (near ? 5.0 : 7.3) + clamp(p.speed / 90, 0, 1) * (near ? 0.6 : 1.2);
    const hgt = near ? 1.75 : 2.55;
    const want = TMP.set(cx - Math.sin(this.yaw) * dist, cy + hgt, cz - Math.cos(this.yaw) * dist);
    if (this.fresh) {
      this.pos.copy(want);
      this.fresh = false;
    } else {
      this.pos.x = damp(this.pos.x, want.x, 14, dt);
      this.pos.z = damp(this.pos.z, want.z, 14, dt);
      this.pos.y = damp(this.pos.y, want.y, 7, dt);
    }
    cam.position.set(this.pos.x + jx, this.pos.y + jy, this.pos.z);
    this.look.set(cx + Math.sin(this.yaw) * 6, cy + (near ? 0.95 : 1.15), cz + Math.cos(this.yaw) * 6);
    cam.lookAt(this.look);
    // lean with the banking
    cam.rotateZ(-p.pos.bank * 0.45);
    cam.fov = fov;
    cam.updateProjectionMatrix();
  }

  /** Broadcast-style trackside cameras that pan and zoom to follow the car. */
  private tvCam(dt: number, car: RaceCar, track: Track): void {
    const cam = this.camera;
    const s = car.phys.pos.s;
    const spacing = 150;
    const L = track.length;
    const idx = Math.floor((((s - 30) % L) + L) % L / spacing);
    if (idx !== this.tvIndex) {
      this.tvIndex = idx;
      this.fresh = true;
      const camS = (idx + 1) * spacing;
      const i = track.indexAt(camS % L);
      const side = idx % 2 === 0 ? 1 : -1;
      // on the verge inside the barrier: everything trackside (boards, stands, rock, buildings) stays behind the lens
      const off = track.hw[i] + (side < 0 ? track.vl[i] : track.vr[i]) * 0.55;
      track.pointAt(camS % L, side * off, this.tvPos);
      this.tvPos.y += track.isTunnel(i) ? 3 : 4 + (idx % 3) * 2.5;
    }
    const root = car.model.root;
    cam.position.copy(this.tvPos);
    cam.lookAt(root.position.x, root.position.y + 0.8, root.position.z);
    const dist = cam.position.distanceTo(root.position);
    const want = clamp((2 * Math.atan(5.5 / dist) * 180) / Math.PI, 7, 58);
    cam.fov = this.fresh ? want : damp(cam.fov, want, 4, dt);
    cam.near = 0.5;
    cam.updateProjectionMatrix();
    this.fresh = false;
  }
}
