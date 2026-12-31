import * as THREE from 'three';
import { mulberry32 } from '../core/math';
import { GeoBuilder } from './GeoBuilder';

type C3 = [number, number, number];
const M = () => new THREE.Matrix4();
const V = new THREE.Vector3();

export function hexColor(h: number): C3 {
  const c = new THREE.Color(h);
  return [c.r, c.g, c.b];
}

/** Cylinder from y=0 to y=h in local space of m. */
export function cylinder(
  g: GeoBuilder,
  m: THREE.Matrix4,
  rBot: number,
  rTop: number,
  h: number,
  seg: number,
  c: C3 | number = 1,
  uRep = 1,
  vRep = 1,
  cap = true,
): void {
  const base: number[] = [];
  const top: number[] = [];
  for (let k = 0; k <= seg; k++) {
    const a = (k / seg) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    V.set(ca * rBot, 0, sa * rBot).applyMatrix4(m);
    base.push(g.v(V.x, V.y, V.z, (k / seg) * uRep, 0, c));
    V.set(ca * rTop, h, sa * rTop).applyMatrix4(m);
    top.push(g.v(V.x, V.y, V.z, (k / seg) * uRep, vRep, c));
  }
  for (let k = 0; k < seg; k++) g.quad(base[k + 1], base[k], top[k], top[k + 1]);
  if (cap && rTop > 0.001) {
    V.set(0, h, 0).applyMatrix4(m);
    const ci = g.v(V.x, V.y, V.z, 0.5, 0.5, c);
    const ring: number[] = [];
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      V.set(Math.cos(a) * rTop, h, Math.sin(a) * rTop).applyMatrix4(m);
      ring.push(g.v(V.x, V.y, V.z, 0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5, c));
    }
    for (let k = 0; k < seg; k++) g.tri(ci, ring[k + 1], ring[k]);
  }
}

export function icosa(g: GeoBuilder, m: THREE.Matrix4, r: number, c: C3 | number, seed: number, jitter = 0.18, detail = 0): void {
  const geo = new THREE.IcosahedronGeometry(r, detail);
  const pos = geo.getAttribute('position');
  const rnd = mulberry32(seed);
  // jitter shared vertices consistently
  const map = new Map<string, THREE.Vector3>();
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let p = map.get(key);
    if (!p) {
      p = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).multiplyScalar(1 + (rnd() - 0.5) * jitter * 2);
      map.set(key, p);
    }
    V.copy(p).applyMatrix4(m);
    const u = 0.5 + p.x / (r * 2);
    const w = 0.5 + p.y / (r * 2);
    g.v(V.x, V.y, V.z, u, w, c);
  }
  const startIdx = g.count - pos.count;
  for (let i = 0; i < pos.count; i += 3) g.tri(startIdx + i, startIdx + i + 1, startIdx + i + 2);
  geo.dispose();
}

/** Vertical quad centred at origin in XY plane facing +Z. uv rect [u0,v0,u1,v1]. */
export function quadXY(g: GeoBuilder, m: THREE.Matrix4, w: number, h: number, uv: [number, number, number, number] = [0, 0, 1, 1], c: C3 | number = 1): void {
  const pts: [number, number, number, number][] = [
    [-w / 2, -h / 2, uv[0], uv[1]],
    [w / 2, -h / 2, uv[2], uv[1]],
    [w / 2, h / 2, uv[2], uv[3]],
    [-w / 2, h / 2, uv[0], uv[3]],
  ];
  const ids = pts.map(([x, y, u, v]) => {
    V.set(x, y, 0).applyMatrix4(m);
    return g.v(V.x, V.y, V.z, u, v, c);
  });
  g.quad(ids[0], ids[1], ids[2], ids[3]);
}

// ---------------------------------------------------------------- prototypes

export interface ProtoPart {
  geo: THREE.BufferGeometry;
  mat: string; // material key resolved by the scenery builder
}

export function palmProto(variant: number): ProtoPart[] {
  const trunk = new GeoBuilder();
  const leaves = new GeoBuilder();
  const rnd = mulberry32(31 + variant * 7);
  const H = 8 + variant * 1.6;
  const lean = 0.8 + rnd() * 1.6;
  const segs = 6;
  let prev: number[] | null = null;
  const topPos = new THREE.Vector3();
  for (let k = 0; k <= segs; k++) {
    const t = k / segs;
    const cx = lean * t * t;
    const y = t * H;
    const r = 0.36 - t * 0.14;
    const ring: number[] = [];
    for (let q = 0; q <= 6; q++) {
      const a = (q / 6) * Math.PI * 2;
      ring.push(trunk.v(cx + Math.cos(a) * r, y, Math.sin(a) * r, q / 6, t * 4, k % 2 ? 0.9 : 1));
    }
    if (prev) for (let q = 0; q < 6; q++) trunk.quad(prev[q + 1], prev[q], ring[q], ring[q + 1]);
    prev = ring;
    if (k === segs) topPos.set(cx, y, 0);
  }
  // coconuts
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    const m = M().makeTranslation(topPos.x + Math.cos(a) * 0.35, topPos.y - 0.45, Math.sin(a) * 0.35);
    trunk.box(m, 0.34, 0.34, 0.34, hexColor(0x5a3a1a));
  }
  // fronds
  const fronds = 8;
  for (let f = 0; f < fronds; f++) {
    const a = (f / fronds) * Math.PI * 2 + rnd() * 0.4;
    const L = 4.2 + rnd() * 1.4;
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const W = 0.85;
    const steps = 4;
    let pl = -1;
    let pr = -1;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const droop = 0.9 * t - (1.9 + rnd() * 0.3) * t * t;
      const c = topPos.clone().addScaledVector(dir, t * L);
      c.y += droop;
      const w = W * Math.sin(Math.min(1, t * 1.2 + 0.15) * Math.PI) + 0.1;
      const l = leaves.v(c.x - side.x * w, c.y - 0.1 * t, c.z - side.z * w, t, 0.05);
      const r = leaves.v(c.x + side.x * w, c.y - 0.1 * t, c.z + side.z * w, t, 0.95);
      if (pl >= 0) leaves.quad(pl, pr, r, l);
      pl = l;
      pr = r;
    }
  }
  return [
    { geo: trunk.build(), mat: 'bark' },
    { geo: leaves.build(), mat: 'palm' },
  ];
}

export function pineProto(variant: number, night = false): ProtoPart[] {
  const g = new GeoBuilder();
  const f = new GeoBuilder();
  const s = 1 + variant * 0.25;
  cylinder(g, M(), 0.25 * s, 0.18 * s, 2.2 * s, 5, hexColor(0x6a4a2a), 1, 1, false);
  const tiers = [
    [2.6, 3.6, 1.2],
    [2.0, 3.0, 3.0],
    [1.3, 2.6, 4.6],
  ];
  for (const [r, h, y] of tiers) {
    cylinder(f, M().makeTranslation(0, y * s, 0), r * s, 0, h * s, 7, night ? hexColor(0x8ab0a0) : 1, 2, 1, false);
    // underside
    cylinder(f, M().makeTranslation(0, y * s, 0).multiply(M().makeScale(1, -0.08, 1)), r * s, 0, h * s, 7, 0.6, 2, 1, false);
  }
  return [
    { geo: g.build(), mat: 'trunk' },
    { geo: f.build(true), mat: 'foliage' },
  ];
}

export function roundTreeProto(variant: number): ProtoPart[] {
  const g = new GeoBuilder();
  const f = new GeoBuilder();
  const s = 1 + variant * 0.3;
  cylinder(g, M(), 0.3 * s, 0.2 * s, 3 * s, 5, hexColor(0x7a5230), 1, 1, false);
  icosa(f, M().makeTranslation(0, 4.2 * s, 0), 2.6 * s, 1, 17 + variant, 0.22);
  icosa(f, M().makeTranslation(1.2 * s, 3.4 * s, 0.6 * s), 1.6 * s, 0.85, 19 + variant, 0.2);
  return [
    { geo: g.build(), mat: 'trunk' },
    { geo: f.build(true), mat: 'foliage' },
  ];
}

export function bushProto(): ProtoPart[] {
  const f = new GeoBuilder();
  icosa(f, M().makeTranslation(0, 0.6, 0).multiply(M().makeScale(1.4, 0.8, 1.2)), 1.2, 1, 5, 0.25);
  return [{ geo: f.build(true), mat: 'foliage' }];
}

export function rockProto(variant: number): ProtoPart[] {
  const g = new GeoBuilder();
  const m = M().makeScale(1.4 + variant * 0.3, 0.9 + variant * 0.2, 1.1).premultiply(M().makeTranslation(0, 0.5, 0));
  icosa(g, m, 2, 1, 41 + variant * 3, 0.3);
  return [{ geo: g.build(true), mat: 'rock' }];
}

export function streetlightProto(): ProtoPart[] {
  const g = new GeoBuilder();
  const l = new GeoBuilder();
  const grey = hexColor(0x7a7e8a);
  g.box(M().makeTranslation(0, 4.5, 0), 0.24, 9, 0.24, grey);
  g.box(M().makeTranslation(1.3, 8.9, 0), 2.8, 0.18, 0.18, grey);
  g.box(M().makeTranslation(2.6, 8.75, 0), 1.0, 0.28, 0.5, hexColor(0x40444e));
  l.box(M().makeTranslation(2.6, 8.58, 0), 0.8, 0.08, 0.36, 1);
  return [
    { geo: g.build(true), mat: 'metal' },
    { geo: l.build(), mat: 'lamp' },
  ];
}

export function chevronSignProto(): ProtoPart[] {
  const g = new GeoBuilder();
  const s = new GeoBuilder();
  g.box(M().makeTranslation(0, 0.7, 0), 0.1, 1.4, 0.1, hexColor(0x505560));
  quadXY(s, M().makeTranslation(0, 1.45, 0.06), 1.3, 1.0);
  return [
    { geo: g.build(true), mat: 'metal' },
    { geo: s.build(), mat: 'sign' },
  ];
}

export function coneProto(): ProtoPart[] {
  const g = new GeoBuilder();
  cylinder(g, M(), 0.25, 0.04, 0.7, 6, hexColor(0xff6a00), 1, 1, false);
  g.box(M().makeTranslation(0, 0.03, 0), 0.5, 0.06, 0.5, hexColor(0xff6a00));
  return [{ geo: g.build(true), mat: 'plain' }];
}

export function vendingProto(): ProtoPart[] {
  const body = new GeoBuilder();
  const glow = new GeoBuilder();
  body.box(M().makeTranslation(0, 0.9, 0), 1.0, 1.8, 0.8, hexColor(0xd02030));
  quadXY(glow, M().makeTranslation(0, 1.05, 0.41), 0.86, 1.2);
  return [
    { geo: body.build(true), mat: 'plain' },
    { geo: glow.build(), mat: 'vending' },
  ];
}

// ---------------------------------------------------------------- static builders (merged per material)

export function billboard(g: GeoBuilder, posts: GeoBuilder, m: THREE.Matrix4, brand: number, w = 8, h = 2, lift = 2.6): void {
  const v0 = 1 - (brand + 1) / 8;
  const v1 = 1 - brand / 8;
  // front and back faces
  quadXY(g, m.clone().multiply(M().makeTranslation(0, lift + h / 2, 0.06)), w, h, [0, v0 + 0.004, 1, v1 - 0.004]);
  quadXY(g, m.clone().multiply(M().makeTranslation(0, lift + h / 2, -0.06)).multiply(M().makeRotationY(Math.PI)), w, h, [0, v0 + 0.004, 1, v1 - 0.004]);
  posts.box(m.clone().multiply(M().makeTranslation(0, lift + h / 2, 0)), w + 0.2, h + 0.2, 0.1, 0.35);
  for (const x of [-w * 0.35, w * 0.35]) posts.box(m.clone().multiply(M().makeTranslation(x, lift / 2, 0)), 0.2, lift, 0.2, 0.6);
}

/** Grandstand along local +X (length L), seats rising toward local -Z (away from track facing +Z). */
export function grandstand(seats: GeoBuilder, crowd: GeoBuilder, roof: GeoBuilder, m: THREE.Matrix4, L: number, rows = 7, roofOn = true): void {
  const step = 1.6;
  const rise = 1.0;
  for (let r = 0; r < rows; r++) {
    const z0 = -r * step;
    const y0 = 1.2 + r * rise;
    // riser with crowd (faces +Z)
    const riser = m.clone().multiply(M().makeTranslation(0, y0 + rise / 2, z0));
    quadXY(crowd, riser, L, rise, [0, 0.5, L / 8, 1]);
    // tread
    const pts = [
      [-L / 2, y0 + rise, z0],
      [L / 2, y0 + rise, z0],
      [L / 2, y0 + rise, z0 - step],
      [-L / 2, y0 + rise, z0 - step],
    ];
    const ids = pts.map(([x, y, z], k) => {
      V.set(x, y, z).applyMatrix4(m);
      return seats.v(V.x, V.y, V.z, k === 1 || k === 2 ? L / 8 : 0, k >= 2 ? 1 : 0, 0.8);
    });
    seats.quad(ids[0], ids[1], ids[2], ids[3]);
  }
  // front wall
  seats.box(m.clone().multiply(M().makeTranslation(0, 0.6, 0.2)), L, 1.2, 0.4, 0.9);
  // back wall & sides
  const depth = rows * step;
  const topY = 1.2 + rows * rise;
  seats.box(m.clone().multiply(M().makeTranslation(0, topY / 2 + 1, -depth - 0.2)), L, topY + 2, 0.4, 0.75);
  for (const sx of [-L / 2, L / 2]) seats.box(m.clone().multiply(M().makeTranslation(sx, topY / 2 + 0.5, -depth / 2)), 0.4, topY + 1, depth, 0.7);
  if (roofOn) {
    const ry = topY + 5;
    const rm = m.clone().multiply(M().makeTranslation(0, ry, -depth / 2 + 1)).multiply(M().makeRotationX(-0.12));
    roof.box(rm, L + 2, 0.35, depth + 4, 1);
    // light fascia along the front edge so the canopy reads from the track
    seats.box(rm.clone().multiply(M().makeTranslation(0, -0.2, (depth + 4) / 2)), L + 2.4, 1.1, 0.3, 1.25);
    for (let x = -L / 2 + 2; x <= L / 2 - 2; x += Math.max(8, L / 5)) {
      roof.box(m.clone().multiply(M().makeTranslation(x, (topY + ry) / 2 + 0.5, -depth)), 0.4, ry - topY + 3, 0.4, 0.6);
    }
  }
}

/** Box building with textured walls; uv in metres/8. */
export function building(walls: GeoBuilder, roofs: GeoBuilder, m: THREE.Matrix4, w: number, d: number, h: number, c: C3 | number = 1): void {
  const hw = w / 2;
  const hd = d / 2;
  const faces: [number[], number[], number[], number[], number][] = [
    [[-hw, 0, hd], [hw, 0, hd], [hw, h, hd], [-hw, h, hd], w],
    [[hw, 0, -hd], [-hw, 0, -hd], [-hw, h, -hd], [hw, h, -hd], w],
    [[hw, 0, hd], [hw, 0, -hd], [hw, h, -hd], [hw, h, hd], d],
    [[-hw, 0, -hd], [-hw, 0, hd], [-hw, h, hd], [-hw, h, -hd], d],
  ];
  for (const [a, b, cc, dd, len] of faces) {
    const ids = [a, b, cc, dd].map((p, k) => {
      V.set(p[0], p[1], p[2]).applyMatrix4(m);
      const u = (k === 1 || k === 2 ? len : 0) / 8;
      const v = (k >= 2 ? h : 0) / 16;
      return walls.v(V.x, V.y, V.z, u, v, c);
    });
    walls.quad(ids[0], ids[1], ids[2], ids[3]);
  }
  roofs.box(m.clone().multiply(M().makeTranslation(0, h + 0.3, 0)), w + 0.6, 0.6, d + 0.6, 0.8);
}

/** Overhead gantry across the road: two pillars + beam + banner (both faces). */
export function gantry(struct: GeoBuilder, banner: GeoBuilder, m: THREE.Matrix4, span: number, height: number, bannerH = 2.2): void {
  const c = hexColor(0xd8dce6);
  for (const x of [-span / 2, span / 2]) {
    struct.box(m.clone().multiply(M().makeTranslation(x, height / 2, 0)), 0.9, height, 0.9, c);
  }
  struct.box(m.clone().multiply(M().makeTranslation(0, height + bannerH / 2, 0)), span + 0.9, bannerH + 0.4, 0.6, c);
  quadXY(banner, m.clone().multiply(M().makeTranslation(0, height + bannerH / 2, 0.32)), span - 1, bannerH);
  quadXY(banner, m.clone().multiply(M().makeTranslation(0, height + bannerH / 2, -0.32)).multiply(M().makeRotationY(Math.PI)), span - 1, bannerH);
}

// ---------------------------------------------------------------- beach & roadside extras
const PARASOL_COLORS = [
  [0xff3060, 0xffffff],
  [0x1e9bff, 0xfff36b],
  [0x30d060, 0xff8a00],
];

/** Beach parasol: striped octagonal canopy on a pole. */
export function parasolProto(variant: number): ProtoPart[] {
  const g = new GeoBuilder();
  const [ca, cb] = PARASOL_COLORS[variant % PARASOL_COLORS.length];
  g.box(M().makeTranslation(0, 1.2, 0), 0.08, 2.4, 0.08, hexColor(0xe8e8e8));
  const top = g.v(0, 2.75, 0, 0, 0, hexColor(ca));
  const segs = 8;
  for (let k = 0; k < segs; k++) {
    const a0 = (k / segs) * Math.PI * 2;
    const a1 = ((k + 1) / segs) * Math.PI * 2;
    const c = hexColor(k % 2 ? ca : cb);
    const t = g.v(0, 2.75, 0, 0, 0, c);
    const p0 = g.v(Math.cos(a0) * 1.6, 2.15, Math.sin(a0) * 1.6, 0, 0, c);
    const p1 = g.v(Math.cos(a1) * 1.6, 2.15, Math.sin(a1) * 1.6, 0, 0, c);
    g.tri(t, p1, p0);
    g.tri(t, p0, p1);
  }
  void top;
  // towel
  g.box(M().makeTranslation(0.9, 0.03, 0.3), 0.9, 0.04, 1.8, hexColor(variant % 2 ? 0xfff36b : 0x8ff0ff));
  return [{ geo: g.build(true), mat: 'plain' }];
}

/** Small painted beach hut. */
export function hutProto(variant: number): ProtoPart[] {
  const g = new GeoBuilder();
  const cols = [0xff6a8a, 0x40c8ff, 0xffd21f, 0x60e080];
  const c = cols[variant % cols.length];
  g.box(M().makeTranslation(0, 1.3, 0), 2.6, 2.6, 2.2, hexColor(c));
  g.box(M().makeTranslation(0, 1.1, 1.12), 1.0, 2.0, 0.06, hexColor(0xffffff));
  // pitched roof
  const r = hexColor(0xf4f4f4);
  const a = g.v(-1.6, 2.6, -1.4, 0, 0, r);
  const b = g.v(1.6, 2.6, -1.4, 0, 0, r);
  const d = g.v(1.6, 2.6, 1.4, 0, 0, r);
  const e = g.v(-1.6, 2.6, 1.4, 0, 0, r);
  const ta = g.v(-1.6, 3.6, 0, 0, 0, r);
  const tb = g.v(1.6, 3.6, 0, 0, 0, r);
  g.quad(e, d, tb, ta);
  g.quad(b, a, ta, tb);
  g.tri(a, e, ta);
  g.tri(d, b, tb);
  return [{ geo: g.build(true), mat: 'plain' }];
}

/** Lifeguard tower on stilts. */
export function lifeguardProto(): ProtoPart[] {
  const g = new GeoBuilder();
  const wood = hexColor(0xf8f8f8);
  for (const [x, z] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ])
    g.box(M().makeTranslation(x, 1.6, z), 0.18, 3.2, 0.18, wood);
  g.box(M().makeTranslation(0, 3.4, 0), 2.6, 0.2, 2.6, wood);
  g.box(M().makeTranslation(0, 4.2, -1.2), 2.6, 1.4, 0.15, hexColor(0xe02030));
  g.box(M().makeTranslation(-1.2, 4.2, 0), 0.15, 1.4, 2.6, hexColor(0xe02030));
  g.box(M().makeTranslation(1.2, 4.2, 0), 0.15, 1.4, 2.6, hexColor(0xe02030));
  g.box(M().makeTranslation(0, 5.0, 0), 3.0, 0.2, 3.0, hexColor(0xffd21f));
  g.box(M().makeTranslation(0, 1.6, 1.6), 0.8, 0.12, 1.4, wood);
  return [{ geo: g.build(true), mat: 'plain' }];
}

/** Roadside delineator post with a retro-reflective patch. */
export function delineatorProto(): ProtoPart[] {
  const g = new GeoBuilder();
  const s = new GeoBuilder();
  g.box(M().makeTranslation(0, 0.55, 0), 0.14, 1.1, 0.14, hexColor(0xf0f0f0));
  g.box(M().makeTranslation(0, 1.0, 0), 0.15, 0.12, 0.15, hexColor(0x202020));
  quadXY(s, M().makeTranslation(0, 0.85, 0.08), 0.12, 0.22);
  quadXY(s, M().makeTranslation(0, 0.85, -0.08).multiply(M().makeRotationY(Math.PI)), 0.12, 0.22);
  return [
    { geo: g.build(true), mat: 'plain' },
    { geo: s.build(), mat: 'reflector' },
  ];
}

/** Stone lantern for the mountain pass. */
export function lanternProto(): ProtoPart[] {
  const g = new GeoBuilder();
  const l = new GeoBuilder();
  const stone = hexColor(0x8a8a90);
  g.box(M().makeTranslation(0, 0.25, 0), 0.9, 0.5, 0.9, stone);
  g.box(M().makeTranslation(0, 1.0, 0), 0.35, 1.0, 0.35, stone);
  g.box(M().makeTranslation(0, 2.1, 0), 1.3, 0.25, 1.3, stone);
  cylinder(g, M().makeTranslation(0, 2.2, 0), 0.9, 0.1, 0.6, 4, stone, 1, 1, false);
  l.box(M().makeTranslation(0, 1.75, 0), 0.62, 0.5, 0.62, 1);
  g.box(M().makeTranslation(0, 1.48, 0), 0.8, 0.08, 0.8, stone);
  return [
    { geo: g.build(true), mat: 'plain' },
    { geo: l.build(), mat: 'lamp' },
  ];
}
