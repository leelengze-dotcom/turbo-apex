import * as THREE from 'three';
import { smoothstep } from '../../core/math';
import { PAL } from '../../render/PixelFont';
import {
  billboardRow,
  blimp,
  buildingAt,
  checkpointGantry,
  ferrisWheel,
  grandstands,
  groundLogo,
  palmRow,
  wallAds,
} from '../decor';
import type { TrackDef } from '../TrackDef';

/**
 * SUNSHINE SPEEDWAY — beginner. A wide tri-oval with steep banking, a gentle
 * back-stretch S, grandstands, palm trees and a blimp overhead.
 */
export const sunshine: TrackDef = {
  id: 'sunshine',
  name: 'SUNSHINE SPEEDWAY',
  subtitle: 'BEGINNER',
  difficulty: 1,
  laps: 3,
  width: 24,
  vergeL: 11,
  vergeR: 2.5,
  wallL: 'armco',
  wallR: 'fence',
  wallHeight: 1.3,
  bankK: 2900,
  maxBank: 17,
  kerbs: false,
  startHeading: 90,
  gridBack: 14,
  segments: [
    { len: 170, right: 'stands', left: 'pits' },
    { arc: [430, 30], right: 'stands' },
    { len: 110, adjust: true, right: 'stands', left: 'infield' },
    { arc: [178, 165], right: 'outer' },
    { len: 200, right: 'hotels' },
    { arc: [330, -22], bank: 0.35, right: 'palms' },
    { arc: [330, 22], bank: 0.35 },
    { len: 200, adjust: true, right: 'ads' },
    { arc: [178, 165], right: 'outer' },
    { len: 165, right: 'stands', left: 'pits' },
  ],
  checkpoints: [0.36, 0.69],
  time: { initial: 30, extend: [16, 13, 14] },
  theme: {
    night: false,
    skyTop: 0x1450ff,
    skyHorizon: 0xa8ecff,
    skyGround: 0x7ab0d8,
    fog: 0xbce8ff,
    fogNear: 260,
    fogFar: 820,
    sun: 0xfff2d8,
    sunIntensity: 2.4,
    sunDir: [-0.45, 0.72, 0.52],
    hemiSky: 0xcfeaff,
    hemiGround: 0x6a8a4a,
    hemiIntensity: 1.9,
    road: 'speedway',
    vergeTex: 'grassStripe',
    clouds: 16,
    stars: false,
    sunVisible: true,
  },
  terrain: {
    margin: 420,
    cell: 10,
    baseHeight: 0,
    blend: 30,
    noiseAmp: 6,
    shape: (_x, _z, dist) => smoothstep(280, 520, dist) * 34,
    color: (h, slope, x, z, dist) => {
      const stripe = Math.floor((x + z * 0.3) / 14) % 2 === 0 ? 1 : 0.9;
      if (dist > 300) {
        const t = Math.min(1, (h - 4) / 30);
        return [0.34 + t * 0.2, 0.62 - t * 0.1, 0.25 + t * 0.05];
      }
      if (slope > 0.6) return [0.55, 0.48, 0.38];
      return [0.36 * stripe, 0.72 * stripe, 0.28 * stripe];
    },
  },
  music: 'sunshine',
  aiPace: 0.94,
  decorate: ({ track, scenery: sc, sky, terrain }) => {
    const L = track.length;
    const seg = (k: number) => track.segStart[k];
    // grandstands outside the front stretch (both sides of the line)
    grandstands(sc, L - 150, L - 4, 1, 4, 44, 9);
    grandstands(sc, 8, seg(2) + 60, 1, 4, 44, 9);
    grandstands(sc, seg(3) + 40, seg(3) + 200, 1, 6, 40, 6, false);
    grandstands(sc, seg(8) + 300, seg(8) + 470, 1, 6, 40, 6, false);
    // ads on the outside wall along the back straight and turns
    wallAds(sc, seg(4), seg(8), 9, 1);
    wallAds(sc, seg(3) + 210, seg(3) + 480, 9, 1);
    wallAds(sc, seg(8) + 10, seg(8) + 290, 9, 1);
    // infield: billboards behind the armco, palms
    billboardRow(sc, seg(3) + 20, seg(4) + 160, 38, -1, 4);
    billboardRow(sc, seg(8) + 20, seg(9) - 20, 38, -1, 4);
    palmRow(sc, seg(4), seg(8) + 180, 26, -1, 9);
    palmRow(sc, seg(4), seg(8) + 180, 21, 1, 22);
    palmRow(sc, seg(9), L - 160, 24, -1, 12);
    // outside back straight: hotels and palms
    for (let s = seg(4) + 20; s < seg(8) + 160; s += 55) {
      const p = sc.side(s, 1, 60 + sc.rnd() * 40);
      if (sc.clear(p.x, p.z, 20)) buildingAt(sc, p.x, p.z, p.rot, 28, 18, 22 + sc.rnd() * 30, 'hotel', [0xffffff, 0xffe2c8, 0xd8f4ff, 0xfff0b8][(sc.rnd() * 4) | 0]);
    }
    sc.scatterArea(['palm0', 'palm1', 'palm2', 'tree0', 'bush'], track.minX - 300, track.minZ - 300, track.maxX + 300, track.maxZ + 300, 420, 8);
    // pit building in the infield along the front stretch
    {
      const walls = sc.stat('pitWalls', () => new THREE.MeshLambertMaterial({ vertexColors: true }), true);
      for (let s = L - 120; s < L + 140; s += 12) {
        const p = sc.side(s % L, -1, 6);
        const m = new THREE.Matrix4().makeTranslation(p.x, p.y, p.z).multiply(new THREE.Matrix4().makeRotationY(p.rot));
        const col = [0xff2d4a, 0x1e5bff, 0xffcf1a, 0x36d05a][Math.floor(s / 12) % 4];
        walls.box(m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 2.5, -4)), 11.4, 5, 8, [0.92, 0.92, 0.95]);
        const c = new THREE.Color(col);
        walls.box(m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 1.9, 0.02)), 8, 3.6, 0.2, [c.r, c.g, c.b]);
        walls.box(m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 5.3, -3)), 12, 0.5, 10, [0.2, 0.3, 0.8]);
      }
    }
    // infield centre: logo, ferris wheel, blimp
    const cx = (track.minX + track.maxX) / 2;
    const cz = (track.minZ + track.maxZ) / 2;
    groundLogo(sc, cx, cz, 0, 140);
    ferrisWheel(sc, cx + 120, cz - 40, 0.4, 22);
    blimp(sc, cx, cz, 260, 95);
    checkpointGantry(sc, track.def.checkpoints[0] * L);
    checkpointGantry(sc, track.def.checkpoints[1] * L);
    void terrain;
    // horizon
    sky.addMountains(0, Math.PI * 2, 30, 90, 0x7aa6c8, 11, 620, 0x9cc6e0);
    sky.addMountains(Math.PI * 0.1, Math.PI * 0.9, 50, 140, 0x5f8db8, 12, 660, 0x86b2d8);
    void PAL;
  },
};
