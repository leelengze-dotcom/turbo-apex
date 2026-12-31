import * as THREE from 'three';
import { mulberry32 } from '../core/math';
import { lambert } from '../render/Materials';
import { PAL } from '../render/PixelFont';
import {
  bannerTexture,
  concreteWallTexture,
  glowTexture,
  logoTexture,
  waterfallTexture,
  windowsTexture,
} from '../render/Textures';
import { GeoBuilder } from './GeoBuilder';
import { billboard, building, cylinder, gantry, grandstand, hexColor, quadXY } from './Props';
import type { Scenery } from './Scenery';

const M = () => new THREE.Matrix4();

/** Matrix for a position on the track frame at s with lateral offset d, facing along the track. */
export function frameMatrix(sc: Scenery, s: number, d: number, dy = 0): THREE.Matrix4 {
  const tr = sc.track;
  const p = tr.pointAt(s, d, new THREE.Vector3());
  const h = tr.headingAt(s);
  return M().makeTranslation(p.x, p.y + dy, p.z).multiply(M().makeRotationY(h));
}

export interface StartLights {
  lamps: THREE.MeshBasicMaterial[];
}

/** Start/finish gantry with banner and 3 start lamps facing the grid. */
export function startGantry(sc: Scenery, text: string, bg: string, fg: string[]): StartLights {
  const tr = sc.track;
  const i = 0;
  const span = tr.hw[i] * 2 + tr.vl[i] + tr.vr[i] + 1.5;
  const m = frameMatrix(sc, 4, (tr.vr[i] - tr.vl[i]) / 2);
  // gantry: local X across road -> need to rotate so X axis is across: frame has +Z forward
  const struct = sc.stat('gantryStruct', () => lambert({ vertexColors: true }, sc.night), true);
  const ban = sc.stat('banner_' + text, () => new THREE.MeshBasicMaterial({ map: bannerTexture(text, bg, fg) }));
  gantry(struct, ban, m, span, 7.5, 2.4);
  const lamps: THREE.MeshBasicMaterial[] = [];
  const geo = new THREE.BoxGeometry(1.1, 1.1, 0.3);
  for (let k = 0; k < 3; k++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0x301010 });
    const mesh = new THREE.Mesh(geo, mat);
    const mm = m.clone().multiply(M().makeTranslation((k - 1) * 1.6, 6.6, -0.4));
    mesh.applyMatrix4(mm);
    sc.group.add(mesh);
    lamps.push(mat);
  }
  // lamp housing
  struct.box(m.clone().multiply(M().makeTranslation(0, 6.6, -0.25)), 5.4, 1.6, 0.3, 0.15);
  return { lamps };
}

export function checkpointGantry(sc: Scenery, s: number): void {
  const tr = sc.track;
  const i = tr.indexAt(s);
  const span = tr.hw[i] * 2 + tr.vl[i] + tr.vr[i] + 1.5;
  const m = frameMatrix(sc, s, (tr.vr[i] - tr.vl[i]) / 2);
  const struct = sc.stat('gantryStruct', () => lambert({ vertexColors: true }, sc.night), true);
  const ban = sc.stat('banner_cp', () => new THREE.MeshBasicMaterial({ map: bannerTexture('CHECKPOINT', '#101010', PAL.gold) }));
  gantry(struct, ban, m, span, 6.5, 1.8);
}

/** Simple overhead banner gantry (no checkpoint semantics). */
export function bannerGantry(sc: Scenery, s: number, text: string, bg: string, fg: string[]): void {
  const tr = sc.track;
  const i = tr.indexAt(s);
  const span = tr.hw[i] * 2 + tr.vl[i] + tr.vr[i] + 1.5;
  const m = frameMatrix(sc, s, (tr.vr[i] - tr.vl[i]) / 2);
  const struct = sc.stat('gantryStruct', () => lambert({ vertexColors: true }, sc.night), true);
  const ban = sc.stat('banner_' + text + bg, () => new THREE.MeshBasicMaterial({ map: bannerTexture(text, bg, fg) }));
  gantry(struct, ban, m, span, 6.5, 1.8);
}

export function billboardRow(sc: Scenery, s0: number, s1: number, step: number, side: number, off: number, lit = false): void {
  const ads = sc.stat(lit ? 'adsLit' : 'ads', () => sc.material(lit ? 'adsLit' : 'ads'));
  const posts = sc.stat('posts', () => sc.material('posts'), true);
  let b = (sc.rnd() * 8) | 0;
  for (let s = s0; s < s1; s += step) {
    const p = sc.side(s, side, off);
    if (!sc.clear(p.x, p.z, 1.5)) continue;
    const m = M().makeTranslation(p.x, p.y - 0.2, p.z).multiply(M().makeRotationY(p.rot));
    billboard(ads, posts, m, b % 8);
    b++;
  }
}

/** Ad panels mounted on the wall face (inside), for speedway walls. */
export function wallAds(sc: Scenery, s0: number, s1: number, step: number, side: number, h = 0.2): void {
  const ads = sc.stat('ads', () => sc.material('ads'));
  const tr = sc.track;
  let b = (sc.rnd() * 8) | 0;
  for (let s = s0; s < s1; s += step) {
    const i = tr.indexAt(s);
    const d = side * (tr.hw[i] + (side < 0 ? tr.vl[i] : tr.vr[i]) - 0.05);
    const m = frameMatrix(sc, s, d, h + 0.55).multiply(M().makeRotationY(side < 0 ? Math.PI / 2 : -Math.PI / 2));
    quadXY(ads, m, 6, 1.0, [0, 1 - ((b % 8) + 1) / 8 + 0.004, 1, 1 - (b % 8) / 8 - 0.004]);
    b++;
  }
}

/** Row of grandstand blocks following the track on one side. */
export function grandstands(sc: Scenery, s0: number, s1: number, side: number, off: number, block = 44, rows = 8, roof = true): void {
  const seats = sc.stat('seats', () => lambert({ map: concreteWallTexture('none'), vertexColors: true, color: 0xb8bcc8 }, sc.night));
  const crowd = sc.stat('crowd', () => sc.material('crowd'));
  const roofG = sc.stat('standRoof', () => lambert({ vertexColors: true, color: 0x2a64e8, emissive: 0x173a8c }, sc.night), true);
  for (let s = s0; s < s1; s += block + 4) {
    const mid = s + block / 2;
    const p = sc.side(mid, side, off);
    const m = M().makeTranslation(p.x, p.y, p.z).multiply(M().makeRotationY(p.rot));
    grandstand(seats, crowd, roofG, m, block, rows, roof);
  }
}

export function buildingRow(
  sc: Scenery,
  s0: number,
  s1: number,
  side: number,
  offMin: number,
  offMax: number,
  kind: 'day' | 'night' | 'hotel',
  hMin: number,
  hMax: number,
): void {
  const walls = sc.stat('bldg_' + kind, () =>
    kind === 'night' ? new THREE.MeshBasicMaterial({ map: windowsTexture('night') }) : lambert({ map: windowsTexture(kind), vertexColors: true }),
  );
  const roofs = sc.stat('roofs', () => lambert({ vertexColors: true, color: kind === 'night' ? 0x22222e : 0x9a9aa6 }, sc.night), true);
  const pastel = [0xffffff, 0xffe8d0, 0xd8f0ff, 0xfff4c0, 0xffd8e8];
  for (let s = s0; s < s1; ) {
    const w = 14 + sc.rnd() * 18;
    const d = 12 + sc.rnd() * 12;
    const h = hMin + sc.rnd() * (hMax - hMin);
    const off = offMin + sc.rnd() * (offMax - offMin) + d / 2;
    const p = sc.side(s + w / 2, side, off);
    if (sc.clear(p.x, p.z, d / 2 + 2)) {
      const m = M().makeTranslation(p.x, p.y - 0.5, p.z).multiply(M().makeRotationY(p.rot));
      building(walls, roofs, m, w, d, h, kind === 'night' ? 1 : hexColor(pastel[(sc.rnd() * pastel.length) | 0]));
    }
    s += w + 3 + sc.rnd() * 10;
  }
}

/** Free-standing building in world coordinates. */
export function buildingAt(sc: Scenery, x: number, z: number, rot: number, w: number, d: number, h: number, kind: 'day' | 'night' | 'hotel', tint = 0xffffff): void {
  const walls = sc.stat('bldg_' + kind, () =>
    kind === 'night' ? new THREE.MeshBasicMaterial({ map: windowsTexture('night') }) : lambert({ map: windowsTexture(kind), vertexColors: true }),
  );
  const roofs = sc.stat('roofs', () => lambert({ vertexColors: true, color: kind === 'night' ? 0x22222e : 0x9a9aa6 }, sc.night), true);
  const y = sc.terrain.heightAt(x, z);
  const m = M().makeTranslation(x, y - 0.5, z).multiply(M().makeRotationY(rot));
  building(walls, roofs, m, w, d, h, kind === 'night' ? 1 : hexColor(tint));
}

export function palmRow(sc: Scenery, s0: number, s1: number, step: number, side: number, off: number): void {
  let k = 0;
  for (let s = s0; s < s1; s += step) {
    const p = sc.side(s, side, off);
    if (!sc.clear(p.x, p.z, 1)) continue;
    sc.place('palm' + (k++ % 3), p.x, p.y - 0.2, p.z, sc.rnd() * 6.28, 0.9 + sc.rnd() * 0.3);
  }
}

export function streetlights(sc: Scenery, s0: number, s1: number, step: number, side: number, off = 0.8, glowColor = 0xffd890): void {
  const tr = sc.track;
  for (let s = s0; s < s1; s += step) {
    const i = tr.indexAt(s);
    if (tr.isTunnel(i)) continue;
    const p = sc.side(s, side, off);
    // arm points along local +X -> rotate so +X points toward the road
    const rot = p.rot - Math.PI / 2;
    sc.place('streetlight', p.x, p.y - 0.2, p.z, rot);
    const ax = Math.sin(rot + Math.PI / 2) * 2.6;
    const az = Math.cos(rot + Math.PI / 2) * 2.6;
    const lp = new THREE.Vector3(p.x + ax, p.y + 8.4, p.z + az);
    sc.lamps.push(lp);
    if (sc.night) sc.glow(lp, glowColor, 5);
  }
}

export function groundLogo(sc: Scenery, x: number, z: number, rot: number, w: number): void {
  const y = sc.terrain.heightAt(x, z) + 0.15;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, w / 4),
    new THREE.MeshLambertMaterial({ map: logoTexture(), transparent: true, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2 }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.rotation.z = rot;
  mesh.position.set(x, y, z);
  sc.group.add(mesh);
}

export function ferrisWheel(sc: Scenery, x: number, z: number, rot: number, radius: number): void {
  const y0 = sc.terrain.heightAt(x, z);
  const root = new THREE.Group();
  root.position.set(x, y0, z);
  root.rotation.y = rot;
  const frame = new GeoBuilder();
  const hub = radius + 4;
  // A-frame legs
  for (const zz of [-2.5, 2.5]) {
    for (const xx of [-1, 1]) {
      const m = M().makeTranslation(xx * radius * 0.32, hub / 2, zz).multiply(M().makeRotationZ(-xx * 0.33));
      frame.box(m, 0.8, hub * 1.06, 0.8, hexColor(0xe8e8f0));
    }
  }
  root.add(new THREE.Mesh(frame.build(true), lambert({ vertexColors: true })));
  const wheel = new THREE.Group();
  wheel.position.y = hub;
  const w = new GeoBuilder();
  const N = 16;
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2;
    const m = M().makeRotationZ(a).multiply(M().makeTranslation(0, radius / 2, 0));
    w.box(m, 0.3, radius, 0.3, hexColor(0xffffff));
    const a2 = a + Math.PI / N;
    const chord = 2 * radius * Math.sin(Math.PI / N);
    const m2 = M().makeRotationZ(a2).multiply(M().makeTranslation(0, radius * Math.cos(Math.PI / N), 0));
    for (const zz of [-1.2, 1.2]) w.box(m2.clone().multiply(M().makeTranslation(0, 0, zz)), chord, 0.4, 0.4, hexColor(0xff2d6f));
  }
  wheel.add(new THREE.Mesh(w.build(true), lambert({ vertexColors: true })));
  const cabs: THREE.Mesh[] = [];
  const cabCols = [0xff2d4a, 0xffcf1a, 0x31d7ff, 0x36d05a, 0xff8a00, 0xff5cc8];
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2, 2.2, 2), lambert({ color: cabCols[k % cabCols.length] }));
    cab.position.set(Math.sin(a) * radius, Math.cos(a) * radius - 1.2, 0);
    wheel.add(cab);
    cabs.push(cab);
  }
  root.add(wheel);
  sc.group.add(root);
  sc.animators.push((t) => {
    wheel.rotation.z = t * 0.06;
    // keep cabins upright
    for (const c of cabs) c.rotation.z = -wheel.rotation.z;
  });
}

export function blimp(sc: Scenery, cx: number, cz: number, radius: number, height: number): void {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(6, 10, 7), lambert({ color: 0xf4f4f8, flatShading: true }));
  body.scale.set(1, 1, 3.2);
  g.add(body);
  const finMat = lambert({ color: 0xff2d6f, flatShading: true });
  for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.4, 5, 5), finMat);
    fin.position.set(Math.sin(r) * 3.5, Math.cos(r) * 3.5, -15);
    fin.rotation.z = -r;
    g.add(fin);
  }
  const gond = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.6, 6), lambert({ color: 0x2a2a3a }));
  gond.position.set(0, -6.2, 1);
  g.add(gond);
  const logoMat = new THREE.MeshBasicMaterial({ map: logoTexture(), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide });
  for (const sx of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(22, 5.5), logoMat);
    p.position.set(sx * 6.1, 0.5, 0);
    p.rotation.y = sx * Math.PI / 2;
    if (sx < 0) p.scale.x = -1;
    g.add(p);
  }
  sc.group.add(g);
  sc.animators.push((t) => {
    const a = t * 0.025;
    g.position.set(cx + Math.cos(a) * radius, height + Math.sin(t * 0.3) * 1.5, cz + Math.sin(a) * radius);
    g.rotation.y = -a;
    g.rotation.z = Math.sin(t * 0.4) * 0.03;
  });
}

/**
 * Waterfall sheet facing +Z after rotation `rot` (toward the viewer/road).
 * lean: how far the top sits back (away from the viewer) so the water can follow a sloped rock face.
 * pool: splash pool at the foot (off for falls that end right beside the road).
 */
export function waterfall(sc: Scenery, x: number, z: number, rot: number, top: number, bottom: number, width: number, opts: { lean?: number; pool?: boolean } = {}): void {
  const lean = opts.lean ?? 0;
  const withPool = opts.pool ?? true;
  const tex = waterfallTexture().clone();
  tex.needsUpdate = true;
  tex.repeat.set(width / 8, (top - bottom) / 16);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.92, side: THREE.DoubleSide, color: sc.night ? 0x6080a0 : 0xffffff });
  const h = top - bottom;
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, h, 1, 6), mat);
  // follow the rock face back as it rises, with a small lip where the water spills over the edge
  const pos = plane.geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) + h / 2) / h;
    pos.setZ(i, -lean * t + Math.pow(t, 6) * (lean > 0 ? 0.9 : 2.5));
  }
  plane.geometry.computeVertexNormals();
  plane.position.set(x, bottom + h / 2, z);
  plane.rotation.y = rot;
  sc.group.add(plane);
  const fx = Math.sin(rot);
  const fz = Math.cos(rot);
  let foamX = x;
  let foamZ = z;
  if (withPool) {
    const pool = new THREE.Mesh(
      new THREE.CircleGeometry(width * 0.9, 10),
      new THREE.MeshBasicMaterial({ color: 0xbfefff, transparent: true, opacity: 0.85 }),
    );
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(x + fx * width * 0.4, bottom + 0.3, z + fz * width * 0.4);
    sc.group.add(pool);
    foamX = pool.position.x;
    foamZ = pool.position.z;
  }
  const mist = new THREE.Mesh(
    new THREE.PlaneGeometry(width * (withPool ? 1.8 : 1.3), width * (withPool ? 1 : 0.6)),
    new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, opacity: 0.55, depthWrite: false }),
  );
  mist.position.set(foamX + fx * 0.3, bottom + width * (withPool ? 0.35 : 0.22), foamZ + fz * 0.3);
  mist.rotation.y = rot;
  sc.group.add(mist);
  sc.animators.push((t) => {
    tex.offset.y = t * 1.6;
    mist.scale.setScalar(1 + Math.sin(t * 3) * 0.06);
  });
}

export function sailboat(sc: Scenery, x: number, z: number, rot: number, color: number): void {
  const g = new GeoBuilder();
  g.box(M().makeTranslation(0, 0.6, 0), 2.4, 1.2, 8, hexColor(0xf4f4f4));
  g.box(M().makeTranslation(0, 1.4, -0.5), 1.6, 0.6, 3, hexColor(0xd8c8a8));
  cylinder(g, M().makeTranslation(0, 1, 0.6), 0.1, 0.08, 10, 4, hexColor(0xc8c8c8));
  const sail = new GeoBuilder();
  const a = sail.v(0, 2, 0.4);
  const b = sail.v(0, 10.5, 0.6);
  const c = sail.v(0, 2.2, -3.6);
  sail.tri(a, b, c);
  const mesh = new THREE.Group();
  mesh.add(new THREE.Mesh(g.build(true), lambert({ vertexColors: true })));
  mesh.add(new THREE.Mesh(sail.build(), lambert({ color, side: THREE.DoubleSide })));
  mesh.position.set(x, 0, z);
  mesh.rotation.y = rot;
  sc.group.add(mesh);
  const ph = x * 0.01;
  sc.animators.push((t) => {
    mesh.position.y = Math.sin(t * 1.2 + ph) * 0.25 - 0.3;
    mesh.rotation.z = Math.sin(t * 0.9 + ph) * 0.05;
  });
}

export function lighthouse(sc: Scenery, x: number, z: number): void {
  const y = sc.terrain.heightAt(x, z);
  const g = new GeoBuilder();
  const H = 26;
  const segs = 6;
  for (let k = 0; k < segs; k++) {
    const r0 = 3.2 - (k / segs) * 1.2;
    const r1 = 3.2 - ((k + 1) / segs) * 1.2;
    cylinder(g, M().makeTranslation(0, (k * H) / segs, 0), r0, r1, H / segs, 10, hexColor(k % 2 ? 0xe02030 : 0xf8f8f8), 1, 1, false);
  }
  g.box(M().makeTranslation(0, H + 0.3, 0), 5, 0.6, 5, hexColor(0x303038));
  cylinder(g, M().makeTranslation(0, H + 3.6, 0), 2.2, 0.2, 2, 8, hexColor(0xe02030));
  const mesh = new THREE.Mesh(g.build(true), lambert({ vertexColors: true }));
  mesh.position.set(x, y - 0.5, z);
  sc.group.add(mesh);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff6c0 });
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 3, 8), lampMat);
  lamp.position.set(x, y + H + 2, z);
  sc.group.add(lamp);
}

export function radioTower(sc: Scenery, x: number, z: number, h: number): void {
  const y = sc.terrain.heightAt(x, z);
  const g = new GeoBuilder();
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const m = M().makeTranslation(Math.cos(a) * 1.5, h / 2, Math.sin(a) * 1.5).multiply(M().makeRotationAxis(new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)), 0.02));
    g.box(m, 0.3, h, 0.3, hexColor(0xd04040));
  }
  for (let yy = 4; yy < h; yy += 6) g.box(M().makeTranslation(0, yy, 0), 3.2, 0.25, 3.2, hexColor(0xe8e8e8));
  const mesh = new THREE.Mesh(g.build(true), lambert({ vertexColors: true }));
  mesh.position.set(x, y, z);
  sc.group.add(mesh);
  const light = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff2020, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
  );
  light.scale.set(14, 14, 1);
  light.position.set(x, y + h + 1, z);
  sc.group.add(light);
  sc.animators.push((t) => {
    light.visible = Math.floor(t * 1.4) % 2 === 0;
  });
}

/** Deterministic helper for scattering across many calls. */
export function rngFor(seed: number): () => number {
  return mulberry32(seed);
}
