import * as THREE from 'three';
import { clamp, smoothstep } from '../../core/math';
import { PAL } from '../../render/PixelFont';
import {
  bannerGantry,
  billboardRow,
  buildingRow,
  checkpointGantry,
  lighthouse,
  palmRow,
  sailboat,
  streetlights,
  wallAds,
  waterfall,
} from '../decor';
import type { Scenery } from '../Scenery';
import type { Track } from '../Track';
import type { TrackDef } from '../TrackDef';

/** Per-sample "seaness" of each side, smoothed along the track (prepared once per build). */
let seaL: Float32Array = new Float32Array(0);
let seaR: Float32Array = new Float32Array(0);
/** Per-sample presence of a rock cutting on each side: the hillside behind it is raised to meet it. */
let rockL: Float32Array = new Float32Array(0);
let rockR: Float32Array = new Float32Array(0);
/** A rocky headland out in the bay beside the cliff road, crowned by the lighthouse. */
const HEADLAND = { s: 1010, off: 95, r: 42, h: 15 };
let headX = 0;
let headZ = 0;

function prepareSea(tr: Track): void {
  const n = tr.n;
  const rawL = new Float32Array(n);
  const rawR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    rawL[i] = tr.sideL[i] === 'water' || tr.sideL[i] === 'sea' ? 1 : tr.sideL[i] === 'beach' ? 0.75 : 0;
    rawR[i] = tr.sideR[i] === 'sea' || tr.sideR[i] === 'water' ? 1 : tr.sideR[i] === 'beach' ? 0.75 : tr.sideR[i] === 'cliff' ? 0.9 : 0;
  }
  const sm = (a: Float32Array) => {
    let cur = a;
    for (let p = 0; p < 3; p++) {
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let j = -25; j <= 25; j++) s += cur[(i + j + n) % n];
        out[i] = s / 51;
      }
      cur = out;
    }
    return cur;
  };
  seaL = sm(rawL);
  seaR = sm(rawR);
  const rl = new Float32Array(n);
  const rr = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    rl[i] = tr.wallTypeL(i) === 'rock' ? 1 : 0;
    rr[i] = tr.wallTypeR(i) === 'rock' ? 1 : 0;
  }
  rockL = smRock(rl, n);
  rockR = smRock(rr, n);
  const hi = tr.indexAt(HEADLAND.s);
  headX = tr.px[hi] + tr.rx[hi] * (tr.hw[hi] + HEADLAND.off);
  headZ = tr.pz[hi] + tr.rz[hi] * (tr.hw[hi] + HEADLAND.off);
}

/** Light smoothing that keeps the full value through a rock run (max-filter then blur). */
function smRock(a: Float32Array, n: number): Float32Array {
  const grown = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let j = -6; j <= 6; j++) m = Math.max(m, a[(i + j + n) % n]);
    grown[i] = m;
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = -8; j <= 8; j++) s += grown[(i + j + n) % n];
    out[i] = s / 17;
  }
  return out;
}

export const emerald: TrackDef = {
  id: 'emerald',
  name: 'EMERALD COAST',
  subtitle: 'INTERMEDIATE',
  blurb: 'SEASIDE BOULEVARD, CLIFFS, TUNNEL AND BAY BRIDGE',
  difficulty: 2,
  laps: 3,
  width: 17,
  vergeL: 3,
  vergeR: 3,
  wallL: 'concrete',
  wallR: 'railing',
  wallHeight: 1.1,
  bankK: 700,
  maxBank: 7,
  kerbs: true,
  startHeading: 90,
  gridBack: 12,
  segments: [
    { len: 200, h: 4, left: 'town', right: 'beach' },
    { arc: [300, -20], h: 4 },
    { arc: [300, 20], h: 5 },
    { len: 40, h: 6, adjust: true },
    { arc: [170, 80], h: 14, left: 'hill', right: 'sea' },
    { len: 140, h: 24, wl: 'rock', wr: 'railing', right: 'cliff', left: 'cliffwall' },
    { arc: [220, -32], h: 33 },
    { arc: [160, 58], h: 41 },
    { len: 110, h: 45 },
    { arc: [130, 74], h: 47, left: 'hill', right: 'mountain', wl: 'armco', wr: 'rock' },
    { len: 150, h: 47, tags: ['tunnel'], wl: 'concrete', wr: 'concrete' },
    { arc: [320, -24], h: 46, tags: ['tunnel'] },
    { arc: [320, 24], h: 43, wl: 'armco', wr: 'rock' },
    { len: 130, h: 38 },
    { arc: [140, 92], h: 30, right: 'hill', wr: 'armco' },
    { len: 200, h: 22, adjust: true },
    { arc: [700, -14], h: 15, tags: ['bridge'], left: 'water', right: 'sea', wl: 'railing', wr: 'railing' },
    { arc: [110, 72], h: 8, left: 'town', right: 'beach', wl: 'concrete', wr: 'railing' },
    { arc: [120, 30], h: 4 },
  ],
  checkpoints: [0.34, 0.68],
  time: { initial: 32, extend: [19, 18, 18] },
  theme: {
    night: false,
    skyTop: 0x0a5cff,
    skyHorizon: 0xb8f4ff,
    skyGround: 0x58a8d8,
    fog: 0xc8f0ff,
    fogNear: 220,
    fogFar: 760,
    sun: 0xfff0d0,
    sunIntensity: 2.4,
    sunDir: [0.5, 0.75, 0.42],
    hemiSky: 0xd0f0ff,
    hemiGround: 0x7a8a5a,
    hemiIntensity: 1.9,
    road: 'coast',
    vergeTex: 'grass',
    clouds: 14,
    stars: false,
    sunVisible: true,
  },
  terrain: {
    margin: 460,
    cell: 10,
    baseHeight: 30,
    blend: 26,
    noiseAmp: 10,
    prepare: prepareSea,
    shape: (x, z, dist, roadY, i, lat) => {
      if (i < 0) return -40;
      // headland: a steep-sided knoll rising out of the sea. It lies well inside the road-height blend
      // radius, where the terrain base equals roadY, so (height - roadY) gives an absolute height.
      const hr = Math.hypot(x - headX, z - headZ) / HEADLAND.r;
      const knoll = hr < 1 ? HEADLAND.h * Math.min(1, (1 - hr) * 2.2) - roadY : -1e9;
      const sea = lat < 0 ? seaL[i] : seaR[i];
      // land rises into hills away from the road
      const land = smoothstep(30, 300, dist) * 60;
      // sea side: sand or cliffs falling into deep water (steeper when the road is high)
      const near = roadY > 12 ? smoothstep(8, 36, dist) : smoothstep(14, 60, dist);
      const drop = -(roadY + 7) * near - smoothstep(50, 240, dist) * 14;
      // behind a rock cutting the hillside climbs straight away so the cliff face is backed by ground
      const base = Math.max(land * (1 - sea) + drop * sea, knoll);
      const rk = lat < 0 ? rockL[i] : rockR[i];
      if (rk <= 0) return base;
      const cut = rk * (18 * smoothstep(9, 30, dist) + 14 * smoothstep(30, 120, dist));
      return Math.max(base, cut);
    },
    color: (h, slope, _x, _z, dist) => {
      if (h < 0.6) return [0.92, 0.84, 0.6]; // wet sand / shallows
      if (h < 3.2 && dist > 8) return [0.98, 0.9, 0.66]; // beach
      if (slope > 0.85) return [0.62, 0.56, 0.5]; // cliffs
      if (slope > 0.55) return [0.5, 0.56, 0.36];
      const t = clamp((h - 10) / 80, 0, 1);
      return [0.3 + t * 0.12, 0.66 - t * 0.12, 0.3];
    },
  },
  music: 'emerald',
  aiPace: 0.95,
  decorate: ({ track, scenery: sc, sky, terrain }) => decorate(track, sc, terrain, sky),
};

const V = new THREE.Vector3();

function decorate(track: Track, sc: Scenery, terrain: import('../Terrain').Terrain, sky: import('../../render/Sky').Sky): void {
  const L = track.length;
  const seg = (k: number) => track.segStart[k];
  const wrap = (s: number) => ((s % L) + L) % L;
  // ------------------------------------------------------------------ seaside boulevard (both ends of the lap)
  const townA0 = seg(17);
  const townA1 = L;
  const townB0 = 0;
  const townB1 = seg(4) + 40;
  for (const [a, b] of [
    [townA0, townA1],
    [townB0, townB1],
  ]) {
    buildingRow(sc, a, b, -1, 6, 26, 'day', 9, 24);
    palmRow(sc, a + 6, b, 18, -1, 1.2);
    palmRow(sc, a + 15, b, 26, 1, 1.5);
    streetlights(sc, a + 10, b, 44, -1, 0.6);
    // beach life on the sea side
    beach(sc, terrain, ['parasol0', 'parasol1', 'parasol2'], a, b, 7, 7, 26);
    beach(sc, terrain, ['hut0', 'hut1', 'hut2', 'hut3'], a + 20, b, 46, 4, 8);
  }
  for (const s0 of [seg(1) + 30, L - 90]) {
    const p = sc.side(s0, 1, 16);
    sc.place('lifeguard', p.x, p.y - 0.2, p.z, p.rot);
  }
  wallAds(sc, townB0 + 20, seg(1), 9, -1);
  wallAds(sc, townA0 + 30, townA1 - 20, 9, -1);
  billboardRow(sc, seg(2), seg(4), 40, -1, 5);
  bannerGantry(sc, 190, 'EMERALD COAST', '#0a4a6a', PAL.ice);
  // ------------------------------------------------------------------ climb + cliff road
  sc.scatter(['tree0', 'tree1', 'bush', 'palm1'], seg(4), seg(5), 9, -1, 3, 60);
  sc.scatter(['rock0', 'rock1'], seg(4), seg(6), 14, 1, 6, 30, 0.8, 1.6);
  // waterfalls spilling down the cliff face beside the road
  for (const s0 of [seg(5) + 40, seg(7) + 60]) {
    const i = track.indexAt(s0);
    // sit just proud of the leaning rock face (same height formula as the cutting in TrackBuilder)
    const hA = 7 + Math.sin(i * 0.37) * 2 + Math.sin(i * 0.11) * 2.5;
    const d = -(track.hw[i] + track.vl[i]) + 0.3;
    track.pointAt(s0, d, V);
    const rot = Math.atan2(track.rx[i], track.rz[i]);
    const top = V.y + hA + 0.6;
    waterfall(sc, V.x, V.z, rot, top, V.y - 0.3, 6, { lean: 3.2 * ((top - V.y) / (hA + 1)), pool: false });
  }
  // lighthouse on the headland out in the bay
  lighthouse(sc, headX, headZ);
  sc.scatterArea(['rock0', 'rock1', 'bush'], headX - 30, headZ - 30, headX + 30, headZ + 30, 14, 4, 1, 40);
  // ------------------------------------------------------------------ mountain + tunnel approaches
  sc.scatter(['pine0', 'pine1', 'pine0', 'rock0'], seg(9), seg(14), 7, 1, 4, 90, 0.9, 1.5);
  sc.scatter(['tree0', 'tree1', 'pine1', 'bush'], seg(8), seg(15), 8, -1, 3, 80, 0.9, 1.4);
  sc.scatter(['tree0', 'tree1', 'bush', 'palm0'], seg(14), seg(16), 9, 1, 4, 70);
  billboardRow(sc, seg(15) + 20, seg(16) - 20, 45, 1, 4);
  // ------------------------------------------------------------------ the interior: hills with trees, a few houses
  sc.scatterArea(['tree0', 'tree1', 'bush', 'pine0'], track.minX - 100, track.minZ - 100, track.maxX + 100, track.maxZ + 100, 520, 8, 2, 400);
  // ------------------------------------------------------------------ sea: sailboats in open water
  let boats = 0;
  const cols = [0xff3060, 0xffffff, 0x1e9bff, 0xffd21f, 0x30d060];
  for (let k = 0; k < 400 && boats < 10; k++) {
    const x = track.minX - 300 + sc.rnd() * (track.maxX - track.minX + 600);
    const z = track.minZ - 300 + sc.rnd() * (track.maxZ - track.minZ + 600);
    if (terrain.heightAt(x, z) > -4 || !sc.clear(x, z, 50)) continue;
    sailboat(sc, x, z, sc.rnd() * 6.28, cols[boats % cols.length]);
    boats++;
  }
  checkpointGantry(sc, wrap(track.def.checkpoints[0] * L));
  checkpointGantry(sc, wrap(track.def.checkpoints[1] * L));
  // horizon: hazy mountains inland
  sky.addMountains(Math.PI * 1.02, Math.PI * 1.98, 40, 120, 0x7aa0c0, 21, 640, 0xa0c4dc);
}

/** Props on the sand: only where the ground is above the waterline. */
function beach(sc: Scenery, terrain: import('../Terrain').Terrain, names: string[], s0: number, s1: number, step: number, offMin: number, offMax: number): void {
  for (let s = s0; s < s1; s += step * (0.6 + sc.rnd() * 0.8)) {
    const p = sc.side(s, 1, offMin + sc.rnd() * (offMax - offMin));
    const h = terrain.heightAt(p.x, p.z);
    if (h < 0.5 || !sc.clear(p.x, p.z, 2)) continue;
    sc.place(names[(sc.rnd() * names.length) | 0], p.x, h - 0.1, p.z, p.rot + (sc.rnd() - 0.5) * 0.6, 0.9 + sc.rnd() * 0.2);
  }
}
