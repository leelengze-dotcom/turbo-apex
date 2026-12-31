import * as THREE from 'three';
import { clamp } from '../core/math';
import { canvasTexture } from '../render/Textures';
import type { CarSpec } from '../vehicles/CarSpecs';

/** Driver eye point in body space (right-hand drive for Japanese cars: body +X is the car's left). */
export function cockpitEye(spec: CarSpec, out = new THREE.Vector3()): THREE.Vector3 {
  const rhd = spec.origin === 'JAPAN';
  const sec = spec.sections.find((s) => s[9] === 'r') ?? spec.sections[3];
  return out.set(rhd ? -0.34 : 0.34, sec[7] - 0.2, sec[0] + 0.2);
}

/** Interior for the cockpit camera: dashboard, live gauges, steering wheel with gloves, pillars, mirror. */
export class Cockpit {
  readonly group = new THREE.Group();
  private wheel = new THREE.Group();
  private gaugeCanvas: HTMLCanvasElement;
  private gaugeTex: THREE.CanvasTexture;
  readonly mirrorTarget: THREE.WebGLRenderTarget;
  readonly mirrorCam: THREE.PerspectiveCamera;
  private frame = 0;

  constructor(spec: CarSpec) {
    const ws = spec.sections.find((s) => s[9] === 'w') ?? spec.sections[2];
    const sec = spec.sections.find((s) => s[9] === 'r') ?? spec.sections[3];
    const eye = cockpitEye(spec);
    const halfW = ws[6] - 0.04;
    const dark = new THREE.MeshLambertMaterial({ color: 0x34343f, flatShading: true });
    const darker = new THREE.MeshLambertMaterial({ color: 0x101016, flatShading: true });
    const trim = new THREE.MeshLambertMaterial({ color: 0x3a3a48, flatShading: true });
    // dashboard: a wide slab below the cowl line, from just behind the wheel to the windscreen base
    // never above the cowl, or the dash hides the bonnet (upright-windscreen hatchbacks)
    const dashTop = Math.min(eye.y - 0.3, ws[7] - 0.06);
    const dz0 = eye.z + 0.62;
    const dz1 = Math.max(ws[0] + 0.05, eye.z + 1.0);
    const dash = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2, 0.34, dz1 - dz0), dark);
    dash.position.set(0, dashTop - 0.17, (dz0 + dz1) / 2);
    this.group.add(dash);
    // padded lip along the driver-facing edge
    const lip = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2, 0.05, 0.08), trim);
    lip.position.set(0, dashTop - 0.01, dz0 + 0.02);
    this.group.add(lip);
    // centre console with a radio
    const consoleM = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.3), darker);
    consoleM.position.set(0, dashTop - 0.2, dz0 - 0.1);
    this.group.add(consoleM);
    const radio = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.01), new THREE.MeshBasicMaterial({ color: 0x30ff9a }));
    radio.position.set(0, dashTop - 0.1, dz0 - 0.255);
    this.group.add(radio);
    // gauge pod in front of the driver, its face toward the eye
    this.gaugeCanvas = document.createElement('canvas');
    this.gaugeCanvas.width = 64;
    this.gaugeCanvas.height = 32;
    this.gaugeTex = new THREE.CanvasTexture(this.gaugeCanvas);
    this.gaugeTex.magFilter = THREE.NearestFilter;
    this.gaugeTex.minFilter = THREE.NearestFilter;
    this.gaugeTex.generateMipmaps = false;
    // the pod keeps its height relative to the eye; over a dash lowered under the cowl it stands on a binnacle
    const podY = eye.y - 0.3;
    const lift = podY - dashTop;
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12 + lift, 0.14), dark);
    pod.position.set(eye.x, podY + 0.04 - lift / 2, dz0 + 0.07);
    this.group.add(pod);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.025, 0.07), darker);
    brow.position.set(eye.x, podY + 0.11, dz0 + 0.01);
    this.group.add(brow);
    const gauges = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.1), new THREE.MeshBasicMaterial({ map: this.gaugeTex }));
    gauges.position.set(eye.x, podY + 0.045, dz0 - 0.025);
    // face the eye: plane normal is +Z, so turn it around and tip it back toward the driver
    gauges.rotation.order = 'YXZ';
    gauges.rotation.y = Math.PI;
    gauges.rotation.x = -Math.atan2(eye.y - gauges.position.y, gauges.position.z - eye.z);
    this.group.add(gauges);
    // steering wheel: centre ~0.55 m ahead, ~0.38 m below the eye, tilted toward the driver
    const rimMat = new THREE.MeshLambertMaterial({ color: 0x121216, flatShading: true });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.03, 5, 16), rimMat);
    this.wheel.add(rim);
    const spokeMat = new THREE.MeshLambertMaterial({ color: 0x9a9eb4, flatShading: true });
    for (const a of [Math.PI, Math.PI * 0.5 + 0.3, Math.PI * 1.5 - 0.3]) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.18, 0.02), spokeMat);
      sp.position.set(Math.sin(a) * 0.09, Math.cos(a) * 0.09, 0);
      sp.rotation.z = -a;
      this.wheel.add(sp);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.04, 8), new THREE.MeshLambertMaterial({ color: 0xc8102a, flatShading: true }));
    hub.rotation.x = Math.PI / 2;
    hub.position.z = -0.01;
    this.wheel.add(hub);
    // top-centre marker stripe so wheel rotation reads clearly
    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.035, 0.04), new THREE.MeshBasicMaterial({ color: 0xffd21f }));
    mark.position.set(0, 0.19, 0);
    this.wheel.add(mark);
    const glove = new THREE.MeshLambertMaterial({ color: 0xe4e4ee, flatShading: true });
    const sleeve = new THREE.MeshLambertMaterial({ color: 0xc81c2c, flatShading: true });
    const TILT = 0.42;
    const CY = -0.4;
    const CZ = 0.5;
    for (const sx of [-1, 1]) {
      // hands at ten-to-two
      const ang = sx * 0.98;
      const hand = new THREE.Vector3(Math.sin(ang) * 0.19, Math.cos(ang) * 0.19, -0.02);
      const g = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.07), glove);
      g.position.copy(hand);
      g.rotation.z = -ang;
      this.wheel.add(g);
      // forearm runs back toward an elbow low and wide of the driver (given in eye space, mapped into wheel space)
      const elbowEye = new THREE.Vector3(sx * 0.3, -0.62, 0.12);
      const rel = elbowEye.sub(new THREE.Vector3(0, CY, CZ));
      const elbow = new THREE.Vector3(rel.x, rel.y * Math.cos(TILT) - rel.z * Math.sin(TILT), rel.y * Math.sin(TILT) + rel.z * Math.cos(TILT));
      const dir = elbow.clone().sub(hand);
      const len = dir.length();
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.075, len), sleeve);
      arm.position.copy(hand).addScaledVector(dir, 0.5);
      arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize());
      this.wheel.add(arm);
    }
    const wheelPivot = new THREE.Group();
    wheelPivot.position.set(eye.x, eye.y + CY, eye.z + CZ);
    // the wheel plane faces the driver (-Z) and leans back at the top
    wheelPivot.rotation.x = -TILT;
    wheelPivot.add(this.wheel);
    this.group.add(wheelPivot);
    // steering column: from the hub forward into the dash, under the gauge pod
    const colA = new THREE.Vector3(eye.x, eye.y + CY, eye.z + CZ + 0.02);
    const colB = new THREE.Vector3(eye.x, Math.min(eye.y + CY, dashTop - 0.1), dz0 + 0.14);
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.035, colA.distanceTo(colB), 6), darker);
    column.position.copy(colA).add(colB).multiplyScalar(0.5);
    column.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), colB.clone().sub(colA).normalize());
    this.group.add(column);
    // A-pillars from the cowl corners up to the roof
    const cowl = new THREE.Vector3(halfW - 0.04, ws[7], ws[0]);
    const top = new THREE.Vector3(sec[8] + 0.02, sec[7] - 0.04, sec[0]);
    for (const sx of [-1, 1]) {
      const a = new THREE.Vector3(sx * cowl.x, cowl.y, cowl.z);
      const b = new THREE.Vector3(sx * top.x, top.y, top.z);
      const len = a.distanceTo(b);
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.09, len, 0.1), darker);
      pil.position.copy(a).add(b).multiplyScalar(0.5);
      pil.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      this.group.add(pil);
    }
    // header rail above the windscreen
    const roof = new THREE.Mesh(new THREE.BoxGeometry(sec[8] * 2 + 0.1, 0.08, 0.22), darker);
    roof.position.set(0, sec[7] - 0.06, sec[0] + 0.04);
    this.group.add(roof);
    // mirror (shows the mirror camera's render target)
    this.mirrorTarget = new THREE.WebGLRenderTarget(128, 40, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.mirrorCam = new THREE.PerspectiveCamera(42, 128 / 40, 0.5, 400);
    const mirror = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.06), new THREE.MeshBasicMaterial({ map: this.mirrorTarget.texture }));
    mirror.position.set(eye.x * 0.4, eye.y + 0.12, eye.z + 0.58);
    mirror.lookAt(new THREE.Vector3(eye.x, eye.y, eye.z));
    this.mirrorTarget.texture.repeat.set(-1, 1);
    this.mirrorTarget.texture.offset.set(1, 0);
    const mframe = new THREE.Mesh(new THREE.BoxGeometry(0.225, 0.08, 0.025), darker);
    mframe.quaternion.copy(mirror.quaternion);
    mframe.position.copy(mirror.position).add(new THREE.Vector3(0, 0, -0.016).applyQuaternion(mirror.quaternion));
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.12, 0.025), darker);
    stalk.position.copy(mirror.position).add(new THREE.Vector3(0, 0.09, 0.02));
    this.group.add(mframe, mirror, stalk);
  }

  update(steer: number, rpmFrac: number, kmh: number, redline: number): void {
    this.wheel.rotation.z = -steer * 1.7;
    if (this.frame++ % 3 !== 0) return;
    const ctx = this.gaugeCanvas.getContext('2d')!;
    ctx.fillStyle = '#08080c';
    ctx.fillRect(0, 0, 64, 32);
    const dial = (cx: number, frac: number, color: string) => {
      ctx.fillStyle = '#1c1c26';
      ctx.beginPath();
      ctx.arc(cx, 16, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#d8d8e8';
      ctx.lineWidth = 1;
      for (let k = 0; k <= 8; k++) {
        const a = Math.PI * 0.75 + (k / 8) * Math.PI * 1.5;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 11, 16 + Math.sin(a) * 11);
        ctx.lineTo(cx + Math.cos(a) * 13, 16 + Math.sin(a) * 13);
        ctx.stroke();
      }
      const a = Math.PI * 0.75 + clamp(frac, 0, 1.05) * Math.PI * 1.5;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, 16);
      ctx.lineTo(cx + Math.cos(a) * 12, 16 + Math.sin(a) * 12);
      ctx.stroke();
    };
    dial(16, rpmFrac, rpmFrac > 0.9 ? '#ff3030' : '#ff8a00');
    dial(48, kmh / 340, '#ffd21f');
    void redline;
    this.gaugeTex.needsUpdate = true;
  }

  /** Position the mirror camera looking backwards from the car. */
  placeMirror(root: THREE.Object3D): void {
    root.updateMatrixWorld();
    const p = root.localToWorld(new THREE.Vector3(0, 1.3, 0.2));
    const t = root.localToWorld(new THREE.Vector3(0, 1.0, -20));
    this.mirrorCam.position.copy(p);
    this.mirrorCam.lookAt(t);
  }

  dispose(): void {
    this.mirrorTarget.dispose();
    this.gaugeTex.dispose();
  }
}

export { canvasTexture };
