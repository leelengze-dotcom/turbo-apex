import * as THREE from 'three';
import { glowTexture, numberTexture, rimTexture, shadowTexture } from '../render/Textures';
import { cylinder, hexColor } from '../track/Props';
import { GeoBuilder } from '../track/GeoBuilder';
import type { CarSpec, Paint, Section } from './CarSpecs';

const M = () => new THREE.Matrix4();

interface Wheel {
  pivot: THREE.Group;
  spin: THREE.Group;
  front: boolean;
}

function ring(s: Section): [number, number][] {
  const [, y0, w0, y1, w1, y2, w2, y3, w3] = s;
  return [
    [-w0, y0],
    [-w1, y1],
    [-w2, y2],
    [-w3, y3],
    [w3, y3],
    [w2, y2],
    [w1, y1],
    [w0, y0],
  ];
}

/** Low-poly lofted car. Local frame: +Z forward, +Y up, origin on the ground between the axles. */
export class CarModel {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly wheels: Wheel[] = [];
  readonly tailMat = new THREE.MeshBasicMaterial({ color: 0x8a1010 });
  readonly headMat = new THREE.MeshBasicMaterial({ color: 0xfff6dc });
  readonly exhausts: THREE.Vector3[] = [];
  readonly rearWheels: THREE.Vector3[] = [];
  readonly headPos: THREE.Vector3[] = [];
  readonly length: number;
  readonly width: number;
  private glows: THREE.Sprite[] = [];
  private tailGlows: THREE.Sprite[] = [];
  private materials: THREE.Material[] = [];
  private paintMats: { paint: THREE.MeshPhongMaterial; accent: THREE.MeshPhongMaterial; stripe: THREE.MeshPhongMaterial };
  private wheelR: number;
  private spinAngle = 0;

  constructor(
    readonly spec: CarSpec,
    paint: Paint,
    num: number,
    envMap: THREE.Texture | null,
    night = false,
  ) {
    const secs = spec.sections;
    this.length = secs[0][0] - secs[secs.length - 1][0];
    this.width = Math.max(...secs.map((s) => s[4])) * 2;
    this.wheelR = spec.wheel.r;
    const phong = (color: number, extra: THREE.MeshPhongMaterialParameters = {}) => {
      const m = new THREE.MeshPhongMaterial({
        color,
        flatShading: true,
        shininess: 70,
        specular: 0x606060,
        envMap: envMap ?? undefined,
        reflectivity: 0.28,
        combine: THREE.MixOperation,
        ...extra,
      });
      this.materials.push(m);
      return m;
    };
    this.paintMats = { paint: phong(paint.body), accent: phong(paint.accent), stripe: phong(paint.stripe) };
    const glassMat = phong(0x1a2440, { shininess: 120, specular: 0xb0b0c0, reflectivity: 0.55 });
    const darkMat = new THREE.MeshLambertMaterial({ color: 0x121216 });
    const chromeMat = phong(0xd8dce6, { reflectivity: 0.85, shininess: 140 });
    const rallyMat = new THREE.MeshBasicMaterial({ color: 0xfff2b0 });
    this.materials.push(darkMat, rallyMat, this.tailMat, this.headMat);

    const G = {
      paint: new GeoBuilder(),
      accent: new GeoBuilder(),
      stripe: new GeoBuilder(),
      glass: new GeoBuilder(),
      dark: new GeoBuilder(),
      chrome: new GeoBuilder(),
      head: new GeoBuilder(),
      tail: new GeoBuilder(),
      rally: new GeoBuilder(),
    };

    // ---------------------------------------------------------- body loft
    const rings = secs.map(ring);
    for (let k = 0; k < secs.length - 1; k++) {
      const kind = secs[k][9];
      const za = secs[k][0];
      const zb = secs[k + 1][0];
      const ra = rings[k];
      const rb = rings[k + 1];
      for (let e = 0; e < 8; e++) {
        const e2 = (e + 1) % 8;
        let g = G.paint;
        if (e === 7) g = G.dark;
        else if (e === 3 && (kind === 'w' || kind === 'b')) g = G.glass;
        else if ((e === 2 || e === 4) && (kind === 'w' || kind === 'r' || (kind === 'b' && spec.sideGlassRear))) g = G.glass;
        const a = g.v(ra[e][0], ra[e][1], za);
        const b = g.v(ra[e2][0], ra[e2][1], za);
        const c = g.v(rb[e2][0], rb[e2][1], zb);
        const d = g.v(rb[e][0], rb[e][1], zb);
        g.quad(a, b, c, d);
      }
      // stripes on top surfaces
      if (kind === 'n' || kind === 'r' || kind === 't') {
        const ex = spec.extras.stripes;
        const bands: [number, number][] = ex === 'twin' ? [[-0.22, -0.1], [0.1, 0.22]] : ex === 'center' ? [[-0.16, 0.16]] : [];
        for (const [x0, x1] of bands) {
          const ya = ra[3][1] + 0.012;
          const yb = rb[3][1] + 0.012;
          const q = [G.stripe.v(x0, ya, za), G.stripe.v(x1, ya, za), G.stripe.v(x1, yb, zb), G.stripe.v(x0, yb, zb)];
          G.stripe.quad(q[0], q[1], q[2], q[3]);
        }
      }
      if (spec.extras.stripes === 'band') {
        // side band on the lower side faces (e=1 left, e=5 right)
        for (const [e, sgn] of [
          [1, -1],
          [5, 1],
        ] as const) {
          const e2 = e + 1;
          const lerpP = (r: [number, number][], t: number): [number, number] => [r[e][0] + (r[e2][0] - r[e][0]) * t, r[e][1] + (r[e2][1] - r[e][1]) * t];
          const a0 = lerpP(ra, 0.35);
          const a1 = lerpP(ra, 0.75);
          const b0 = lerpP(rb, 0.35);
          const b1 = lerpP(rb, 0.75);
          const off = 0.012 * sgn;
          const q = [G.stripe.v(a0[0] + off, a0[1], za), G.stripe.v(a1[0] + off, a1[1], za), G.stripe.v(b1[0] + off, b1[1], zb), G.stripe.v(b0[0] + off, b0[1], zb)];
          G.stripe.quad(q[0], q[1], q[2], q[3]);
        }
      }
    }
    // caps
    const cap = (k: number, front: boolean) => {
      const r = rings[k];
      const z = secs[k][0];
      const g = G.paint;
      const cy = (secs[k][1] + secs[k][7]) / 2;
      const c = g.v(0, cy, z);
      const ids = r.map(([x, y]) => g.v(x, y, z));
      for (let i = 0; i < 8; i++) {
        const i2 = (i + 1) % 8;
        if (front) g.tri(c, ids[i2], ids[i]);
        else g.tri(c, ids[i], ids[i2]);
      }
    };
    cap(0, true);
    cap(secs.length - 1, false);

    const zf = secs[0][0];
    const zr = secs[secs.length - 1][0];
    const quadZ = (g: GeoBuilder, x: number, y: number, w: number, h: number, z: number, facingFront: boolean) => {
      const a = g.v(x - w / 2, y - h / 2, z);
      const b = g.v(x + w / 2, y - h / 2, z);
      const c = g.v(x + w / 2, y + h / 2, z);
      const d = g.v(x - w / 2, y + h / 2, z);
      if (facingFront) g.quad(a, b, c, d);
      else g.quad(b, a, d, c);
    };
    // lights
    const [hx, hy, hw, hh] = spec.head;
    const [tx, ty, tw, th] = spec.tail;
    for (const sgn of [-1, 1]) {
      quadZ(G.head, sgn * hx, hy, hw, hh, zf + 0.012, true);
      quadZ(G.tail, sgn * tx, ty, tw, th, zr - 0.012, false);
      this.headPos.push(new THREE.Vector3(sgn * hx, hy, zf + 0.1));
    }
    // grille / intake
    quadZ(spec.extras.chromeBumpers ? G.chrome : G.dark, 0, hy - 0.02, Math.max(0.5, hx * 2 - hw - 0.1), hh + 0.12, zf + 0.01, true);
    if (spec.extras.popups) {
      for (const sgn of [-1, 1]) {
        const s1 = secs[1];
        G.dark.box(M().makeTranslation(sgn * 0.5, s1[7] + 0.02, s1[0] - 0.25).multiply(M().makeRotationX(0.12)), 0.42, 0.03, 0.34, 1);
      }
    }
    // ---------------------------------------------------------- extras
    const ex = spec.extras;
    const deckY = (z: number) => {
      // interpolate top height at z
      for (let k = 0; k < secs.length - 1; k++) {
        const a = secs[k];
        const b = secs[k + 1];
        if (z <= a[0] && z >= b[0]) {
          const t = (a[0] - z) / (a[0] - b[0] || 1);
          return a[7] + (b[7] - a[7]) * t;
        }
      }
      return secs[secs.length - 1][7];
    };
    if (ex.wing) {
      const w = ex.wing;
      const dy = deckY(w.z);
      G.accent.box(M().makeTranslation(0, w.y, w.z).multiply(M().makeRotationX(-0.12)), w.w, 0.06, w.chord, 1);
      for (const sgn of [-1, 1]) {
        G.accent.box(M().makeTranslation(sgn * (w.w / 2), w.y - 0.02, w.z), 0.04, 0.22, w.chord + 0.1, 1);
        if (w.struts > 0.05) {
          const hgt = w.y - dy;
          G.dark.box(M().makeTranslation(sgn * w.struts * 2, dy + hgt / 2, w.z + 0.02), 0.05, hgt, 0.16, 1);
        }
      }
    }
    if (ex.hoodScoop) {
      const z = 1.1;
      G.dark.box(M().makeTranslation(0, deckY(z) + 0.07, z), 0.56, 0.14, 0.7, 1);
      G.paint.box(M().makeTranslation(0, deckY(z) + 0.08, z - 0.05), 0.64, 0.12, 0.7, 1);
    }
    if (ex.roofScoop) {
      const z = 0.0;
      G.accent.box(M().makeTranslation(0, deckY(z) + 0.05, z), 0.4, 0.1, 0.36, 1);
    }
    if (ex.ducktail) {
      const z = zr + 0.18;
      G.paint.box(M().makeTranslation(0, deckY(z) + 0.06, z).multiply(M().makeRotationX(0.35)), 1.5, 0.05, 0.3, 1);
    }
    if (ex.splitter) {
      G.dark.box(M().makeTranslation(0, 0.15, zf - 0.05), this.width * 0.98, 0.05, 0.4, 1);
    }
    if (ex.chromeBumpers) {
      G.chrome.box(M().makeTranslation(0, 0.4, zf + 0.03), this.width * 0.9, 0.12, 0.12, 1);
      G.chrome.box(M().makeTranslation(0, 0.44, zr - 0.03), this.width * 0.9, 0.12, 0.12, 1);
    }
    if (ex.rallyLights) {
      for (const x of [-0.45, -0.15, 0.15, 0.45]) {
        cylinder(G.dark, M().makeTranslation(x, 0.86, zf - 0.06).multiply(M().makeRotationX(Math.PI / 2)), 0.11, 0.11, 0.08, 6, 1);
        quadZ(G.rally, x, 0.86, 0.15, 0.15, zf + 0.03, true);
      }
    }
    if (ex.sideIntakes) {
      for (const sgn of [-1, 1]) {
        const s = secs[4];
        const x = sgn * (s[4] + 0.004);
        const a = G.dark.v(x, 0.48, -0.65);
        const b = G.dark.v(x, 0.48, -1.25);
        const c = G.dark.v(x, 0.68, -1.25);
        const d = G.dark.v(x, 0.68, -0.6);
        if (sgn > 0) G.dark.quad(a, b, c, d);
        else G.dark.quad(b, a, d, c);
      }
    }
    if (ex.mudflaps) {
      for (const sgn of [-1, 1]) G.dark.box(M().makeTranslation(sgn * spec.wheel.x, 0.22, spec.wheel.rz - spec.wheel.r - 0.08), 0.3, 0.3, 0.03, 1);
    }
    // side mirrors
    {
      const s = secs.find((q) => q[9] === 'w') ?? secs[2];
      for (const sgn of [-1, 1]) G.paint.box(M().makeTranslation(sgn * (s[6] + 0.1), s[5] + 0.12, s[0] - 0.25), 0.16, 0.1, 0.12, 1);
    }
    // exhausts
    for (const sgn of spec.extras.chromeBumpers ? [-1, 1] : [1]) {
      const p = new THREE.Vector3(sgn * 0.5, 0.3, zr - 0.05);
      cylinder(G.chrome, M().makeTranslation(p.x, p.y, p.z + 0.15).multiply(M().makeRotationX(Math.PI / 2)), 0.06, 0.06, 0.2, 6, 1);
      this.exhausts.push(p);
    }

    const add = (g: GeoBuilder, mat: THREE.Material, flat = true) => {
      if (g.count === 0) return;
      const mesh = new THREE.Mesh(g.build(flat), mat);
      this.body.add(mesh);
    };
    add(G.paint, this.paintMats.paint);
    add(G.accent, this.paintMats.accent);
    add(G.stripe, this.paintMats.stripe);
    add(G.glass, glassMat);
    add(G.dark, darkMat);
    add(G.chrome, chromeMat);
    add(G.head, this.headMat, false);
    add(G.tail, this.tailMat, false);
    add(G.rally, rallyMat, false);

    // racing number decals on doors
    const numTex = numberTexture(num, '#' + new THREE.Color(paint.accent).getHexString());
    const decalMat = new THREE.MeshLambertMaterial({ map: numTex, transparent: true, alphaTest: 0.5 });
    this.materials.push(decalMat);
    const doorSec = secs.find((q) => q[9] === 'r') ?? secs[3];
    for (const sgn of [-1, 1]) {
      const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), decalMat);
      const x = sgn * ((doorSec[4] + doorSec[6]) / 2 + 0.03);
      decal.position.set(x, (doorSec[3] + doorSec[5]) / 2 + 0.02, doorSec[0] - 0.15);
      decal.rotation.y = sgn * (Math.PI / 2);
      this.body.add(decal);
    }

    // ---------------------------------------------------------- wheels
    const tyreMat = new THREE.MeshLambertMaterial({ color: 0x18181c, flatShading: true });
    const rimMat = new THREE.MeshLambertMaterial({ map: rimTexture() });
    this.materials.push(tyreMat, rimMat);
    const wh = spec.wheel;
    for (const [front, z] of [
      [true, wh.fz],
      [false, wh.rz],
    ] as const) {
      for (const sgn of [-1, 1]) {
        const w = !front && wh.rearW ? wh.rearW : wh.w;
        const pivot = new THREE.Group();
        pivot.position.set(sgn * wh.x, wh.r, z);
        const spin = new THREE.Group();
        const tyreGeo = new THREE.CylinderGeometry(wh.r, wh.r, w, 10);
        tyreGeo.rotateZ(Math.PI / 2);
        const tyre = new THREE.Mesh(tyreGeo, tyreMat);
        spin.add(tyre);
        const rim = new THREE.Mesh(new THREE.CircleGeometry(wh.r * 0.7, 10), rimMat);
        rim.position.x = sgn * (w / 2 + 0.004);
        rim.rotation.y = sgn * (Math.PI / 2);
        spin.add(rim);
        pivot.add(spin);
        this.root.add(pivot);
        this.wheels.push({ pivot, spin, front });
        if (!front) this.rearWheels.push(new THREE.Vector3(sgn * wh.x, 0, z));
      }
    }

    // ---------------------------------------------------------- shadow
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(this.width + 0.5, this.length + 0.7),
      new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, color: 0x000000, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    shadow.renderOrder = 1;
    this.root.add(shadow);
    this.root.add(this.body);

    if (night) this.addGlows();
  }

  private addGlows(): void {
    for (const p of this.headPos) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xfff0c0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      s.scale.set(1.5, 1.5, 1);
      s.position.copy(p);
      this.body.add(s);
      this.glows.push(s);
    }
    const [tx, ty] = this.spec.tail;
    const zr = this.spec.sections[this.spec.sections.length - 1][0];
    for (const sgn of [-1, 1]) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff2020, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      s.scale.set(0.7, 0.7, 1);
      s.position.set(sgn * tx, ty, zr - 0.1);
      this.body.add(s);
      this.tailGlows.push(s);
    }
  }

  setPaint(p: Paint): void {
    this.paintMats.paint.color.setHex(p.body);
    this.paintMats.accent.color.setHex(p.accent);
    this.paintMats.stripe.color.setHex(p.stripe);
  }

  /** Hide the front lamp glows (they would flood a camera sitting inside this car). */
  setHeadGlowVisible(v: boolean): void {
    for (const g of this.glows) g.visible = v;
  }

  setBrake(on: boolean): void {
    this.tailMat.color.setHex(on ? 0xff3030 : 0x8a1010);
    for (const g of this.tailGlows) g.scale.setScalar(on ? 1.25 : 0.7);
  }

  /** Wheel spin from distance travelled (m) and front steer angle (rad). */
  animateWheels(distance: number, steer: number): void {
    this.spinAngle += distance / this.wheelR;
    for (const w of this.wheels) {
      w.spin.rotation.x = this.spinAngle;
      if (w.front) w.pivot.rotation.y = steer;
    }
  }

  setVisible(v: boolean): void {
    this.body.visible = v;
    for (const w of this.wheels) w.pivot.visible = v;
  }

  dispose(): void {
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    for (const m of this.materials) m.dispose();
  }
}

export { hexColor };
