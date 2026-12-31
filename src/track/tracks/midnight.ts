import * as THREE from 'three';
import { clamp, smoothstep } from '../../core/math';
import { PAL } from '../../render/PixelFont';
import type { Sky } from '../../render/Sky';
import { bannerGantry, billboardRow, buildingRow, checkpointGantry, radioTower, streetlights } from '../decor';
import type { Scenery } from '../Scenery';
import type { Terrain } from '../Terrain';
import type { Track } from '../Track';
import type { TrackDef } from '../TrackDef';

/** 1 where a side looks out over the valley (terrain falls away). */
let viewL: Float32Array = new Float32Array(0);
let viewR: Float32Array = new Float32Array(0);
let valleyZ = 0;

function prepareView(tr: Track): void {
  const n = tr.n;
  const sm = (pick: (i: number) => number) => {
    let cur = Float32Array.from({ length: n }, (_, i) => pick(i));
    for (let p = 0; p < 3; p++) {
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let j = -20; j <= 20; j++) s += cur[(i + j + n) % n];
        out[i] = s / 41;
      }
      cur = out;
    }
    return cur;
  };
  valleyZ = tr.minZ;
  viewL = sm((i) => (tr.sideL[i] === 'view' ? 1 : 0));
  viewR = sm((i) => (tr.sideR[i] === 'view' ? 1 : 0));
}

export const midnight: TrackDef = {
  id: 'midnight',
  name: 'MIDNIGHT SUMMIT',
  subtitle: 'EXPERT',
  blurb: 'NIGHT MOUNTAIN PASS. HAIRPINS ABOVE THE CITY LIGHTS',
  difficulty: 3,
  laps: 2,
  width: 13,
  vergeL: 2,
  vergeR: 2,
  wallL: 'armco',
  wallR: 'armco',
  wallHeight: 1.0,
  bankK: 500,
  maxBank: 8,
  kerbs: true,
  startHeading: 90,
  gridBack: 12,
  segments: [
    { len: 150, h: 2, left: 'city', right: 'city', wl: 'concrete', wr: 'concrete' },
    { arc: [160, -22], h: 2 },
    { arc: [160, 22], h: 3 },
    { arc: [80, 50], h: 5, left: 'forest', right: 'forest', wl: 'armco', wr: 'armco' },
    { len: 100, h: 13 },
    { arc: [60, 40], h: 17 },
    { arc: [50, 90], h: 23, right: 'mountain' },
    { len: 130, h: 34 },
    { arc: [26, -180], h: 42, bank: 1.6 },
    { len: 130, h: 52 },
    { arc: [28, 180], h: 60, bank: 1.6 },
    { len: 130, h: 70 },
    { arc: [26, -180], h: 78, bank: 1.6 },
    { len: 60, h: 82 },
    { arc: [60, 90], h: 86 },
    { len: 80, h: 88, adjust: true },
    { arc: [90, 90], h: 90, left: 'forest', right: 'view' },
    { len: 180, h: 92 },
    { arc: [70, -60], h: 91 },
    { arc: [70, 60], h: 88 },
    { len: 90, h: 80, right: 'forest' },
    { arc: [45, 90], h: 74, bank: 1.4 },
    { len: 210, h: 55 },
    { arc: [80, -50], h: 49 },
    { arc: [80, 50], h: 42 },
    { len: 170, h: 27 },
    { arc: [60, 90], h: 17, bank: 1.4 },
    { len: 120, h: 3, adjust: true, left: 'city', right: 'city', wl: 'concrete', wr: 'concrete' },
  ],
  checkpoints: [0.3, 0.62],
  time: { initial: 31, extend: [26, 26, 21] },
  theme: {
    night: true,
    skyTop: 0x02021a,
    skyHorizon: 0x1a1450,
    skyGround: 0x0a0820,
    fog: 0x0e0c2a,
    fogNear: 120,
    fogFar: 560,
    sun: 0x8090ff,
    sunIntensity: 0.75,
    sunDir: [-0.3, 0.8, -0.4],
    hemiSky: 0x40489a,
    hemiGround: 0x101020,
    hemiIntensity: 1.25,
    road: 'mountain',
    vergeTex: 'nightGrass',
    clouds: 0,
    stars: true,
    sunVisible: false,
  },
  terrain: {
    margin: 420,
    cell: 10,
    baseHeight: 40,
    blend: 22,
    noiseAmp: 16,
    prepare: prepareView,
    shape: (_x, z, dist, roadY, i, lat) => {
      const up = smoothstep(30, 320, dist) * 90;
      // beyond the summit ridge the land falls away to the city plain
      const plain = smoothstep(valleyZ + 30, valleyZ - 160, z);
      if (i < 0) return up * (1 - plain) - 70 * plain;
      const v = Math.max(lat < 0 ? viewL[i] : viewR[i], plain * smoothstep(60, 200, dist));
      const down = -smoothstep(20, 260, dist) * (roadY + 30);
      return up * (1 - v) + down * v;
    },
    color: (h, slope) => {
      if (slope > 0.8) return [0.32, 0.3, 0.34];
      const t = clamp(h / 160, 0, 1);
      return [0.16 + t * 0.06, 0.26 + t * 0.04, 0.2 + t * 0.06];
    },
  },
  music: 'midnight',
  aiPace: 0.96,
  decorate: ({ track, scenery, sky, terrain }) => decorate(track, scenery, terrain, sky),
};

const V = new THREE.Vector3();

function decorate(track: Track, sc: Scenery, terrain: Terrain, sky: Sky): void {
  const L = track.length;
  const seg = (k: number) => track.segStart[k];
  // ------------------------------------------------------------------ the town at the foot of the pass
  for (const [a, b] of [
    [seg(27) - 10, L],
    [0, seg(3) + 20],
  ]) {
    buildingRow(sc, a, b, -1, 4, 20, 'night', 12, 34);
    buildingRow(sc, a, b, 1, 4, 20, 'night', 10, 30);
    streetlights(sc, a + 8, b, 30, -1, 0.5, 0xffc870);
    streetlights(sc, a + 23, b, 30, 1, 0.5, 0xffc870);
    billboardRow(sc, a + 12, b, 52, 1, 2.5, true);
    for (let s0 = a + 40; s0 < b; s0 += 70) {
      const p = sc.side(s0, -1, 1.2);
      sc.place('vending', p.x, p.y - 0.15, p.z, p.rot);
    }
  }
  bannerGantry(sc, 120, 'MIDNIGHT SUMMIT', '#14002a', PAL.pink);
  // ------------------------------------------------------------------ forest along the climb and descent
  sc.scatter(['pine0', 'pine1', 'pine0', 'rock0'], seg(3), seg(16), 5, -1, 2, 70, 0.9, 1.6, 2);
  sc.scatter(['pine0', 'pine1', 'pine1', 'rock1'], seg(3), seg(16), 5, 1, 2, 70, 0.9, 1.6, 2);
  sc.scatter(['pine0', 'pine1', 'rock0'], seg(16), seg(27), 6, -1, 2, 80, 0.9, 1.6, 2);
  sc.scatter(['pine0', 'pine1', 'rock1'], seg(20), seg(27), 6, 1, 2, 80, 0.9, 1.6, 2);
  sc.scatterArea(['pine0', 'pine1', 'pine1', 'rock0'], track.minX - 220, track.minZ - 220, track.maxX + 220, track.maxZ + 220, 700, 6);
  // ------------------------------------------------------------------ delineators outside the town (both edges)
  for (let s0 = seg(3); s0 < seg(27); s0 += 14) {
    const i = track.indexAt(s0);
    for (const side of [-1, 1]) {
      const v = side < 0 ? track.vl[i] : track.vr[i];
      const d = side * (track.hw[i] + v - 0.35);
      track.pointAt(s0, d, V);
      sc.place('delineator', V.x, V.y - 0.05, V.z, Math.atan2(track.tx[i], track.tz[i]));
    }
  }
  // ------------------------------------------------------------------ chevrons + apex lamps on every tight bend
  for (let k = 0; k < track.def.segments.length; k++) {
    const sg = track.def.segments[k];
    if (!sg.arc || sg.arc[0] > 95) continue;
    const s0 = seg(k);
    const s1 = k + 1 < track.def.segments.length ? seg(k + 1) : L;
    const outside = sg.arc[1] > 0 ? 1 : -1; // left turn -> outside is the right
    for (let s = s0 + 4; s < s1 - 2; s += 9) {
      const p = sc.side(s, outside, 0.6);
      const i = track.indexAt(s);
      track.pointAt(s, outside * (track.hw[i] + (outside < 0 ? track.vl[i] : track.vr[i]) + 0.6), V);
      // face back down the road toward approaching cars, tilted to the turn
      const rot = Math.atan2(-track.tx[i], -track.tz[i]) + outside * 0.5;
      void p;
      sc.place('chevron', V.x, V.y - 0.1, V.z, rot);
    }
    const mid = (s0 + s1) / 2;
    streetlights(sc, mid, mid + 1, 10, outside, 1.2, 0xfff0d0);
    const lp = sc.side(mid - 12, -outside, 1.5);
    if (sg.arc[0] < 40) sc.place('lantern', lp.x, lp.y - 0.1, lp.z, lp.rot);
  }
  // a few lamps on the longer straights so the road reads at night
  for (const k of [4, 7, 9, 11, 17, 20, 22, 25]) streetlights(sc, seg(k) + 30, seg(k + 1) - 20, 70, k % 2 ? 1 : -1, 0.6, 0xffd890);
  // ------------------------------------------------------------------ summit: rest stop + radio tower
  {
    const s0 = seg(17) + 60;
    const p = sc.side(s0, -1, 6);
    for (let k = 0; k < 3; k++) {
      const q = sc.side(s0 + k * 2.2, -1, 2);
      sc.place('vending', q.x, q.y - 0.15, q.z, q.rot);
    }
    const t = sc.side(s0 + 40, -1, 60);
    radioTower(sc, t.x, t.z, 48);
    void p;
  }
  checkpointGantry(sc, track.def.checkpoints[0] * L);
  checkpointGantry(sc, track.def.checkpoints[1] * L);
  // ------------------------------------------------------------------ horizon: the city below the ridge, dark ranges elsewhere
  sky.addSkyline(Math.PI * 1.12, Math.PI * 1.88, 60, 600, -70);
  sky.addSkyline(Math.PI * 0.3, Math.PI * 0.7, 40, 640, -40);
  sky.addMountains(0, Math.PI * 2, 30, 110, 0x141238, 31, 560, 0x1e1a4a);
  void terrain;
}
