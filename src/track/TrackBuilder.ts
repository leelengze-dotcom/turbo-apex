import * as THREE from 'three';
import { clamp, smoothstep } from '../core/math';
import { lambert } from '../render/Materials';
import {
  armcoTexture,
  checkerTexture,
  concreteWallTexture,
  fenceTexture,
  grassTexture,
  gravelTexture,
  kerbTexture,
  pavementTexture,
  railingTexture,
  roadTexture,
  rockTexture,
  sandTexture,
  tunnelTexture,
} from '../render/Textures';
import { GeoBuilder } from './GeoBuilder';
import type { Track } from './Track';
import type { WallType } from './TrackDef';

/** Builds the drivable corridor meshes for a track. */
export function buildTrackMeshes(track: Track): THREE.Group {
  const def = track.def;
  const theme = def.theme;
  const night = theme.night;
  const group = new THREE.Group();
  group.name = 'trackMeshes';
  const n = track.n;

  // tunnel darkness factor
  const tf = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let k = -6; k <= 6; k++) if (track.isTunnel((i + k + n) % n)) m++;
    tf[i] = m / 13;
  }
  const shade = (i: number) => 1 - tf[i] * 0.55;

  const P = (i: number, d: number, dy = 0): [number, number, number] => {
    const tb = Math.tan(track.bank[i]);
    return [track.px[i] + track.rx[i] * d, track.py[i] + d * tb + dy, track.pz[i] + track.rz[i] * d];
  };

  // ---------------------------------------------------------------- road
  const road = new GeoBuilder();
  const ROAD_REPEAT = 24;
  const LAT = [-1, -0.5, 0, 0.5, 1];
  const rows: number[][] = [];
  for (let r = 0; r <= n; r++) {
    const i = r % n;
    const s = r === n ? track.length : track.s[i];
    const hw = track.hw[i];
    const row = LAT.map((f) => {
      const [x, y, z] = P(i, f * hw);
      return road.v(x, y, z, (f + 1) / 2, s / ROAD_REPEAT, shade(i));
    });
    rows.push(row);
  }
  for (let r = 0; r < n; r++)
    for (let k = 0; k < LAT.length - 1; k++) road.quad(rows[r][k], rows[r][k + 1], rows[r + 1][k + 1], rows[r + 1][k]);
  const roadMat = lambert({ map: roadTexture(theme.road), vertexColors: true }, night);
  const roadMesh = new THREE.Mesh(road.build(), roadMat);
  roadMesh.name = 'road';
  group.add(roadMesh);

  // ---------------------------------------------------------------- verges
  // surface per side from the segment's scenery tag: sand on beaches, paving in towns
  const surfaceOf = (tag: string): 'sand' | 'pave' | 'base' =>
    tag === 'beach' ? 'sand' : tag === 'town' || tag === 'city' ? 'pave' : 'base';
  const vergeB = { base: new GeoBuilder(), sand: new GeoBuilder(), pave: new GeoBuilder() };
  const skirt = new GeoBuilder();
  const vergeRow = (i: number, s: number): { d: number[]; p: [number, number, number][]; s: number; sh: number } => {
    const hw = track.hw[i];
    const vl = track.vl[i];
    const vr = track.vr[i];
    const ds = [-(hw + vl), -(hw + vl * 0.5), -hw, hw, hw + vr * 0.5, hw + vr];
    return { d: ds, p: ds.map((d) => P(i, d, -0.02)), s, sh: shade(i) * (track.isBridge(i) ? 0.85 : 1) };
  };
  let prevRow = vergeRow(0, 0);
  for (let r = 0; r < n; r++) {
    const i = r;
    const j = (r + 1) % n;
    const nextRow = vergeRow(j, r + 1 === n ? track.length : track.s[j]);
    const strip = (g: GeoBuilder, a: number, b: number) => {
      const V = (row: typeof prevRow, k: number) => g.v(row.p[k][0], row.p[k][1], row.p[k][2], row.d[k] / 8, row.s / 8, row.sh);
      const v0 = V(prevRow, a);
      const v1 = V(prevRow, b);
      const v2 = V(nextRow, b);
      const v3 = V(nextRow, a);
      g.quad(v0, v1, v2, v3);
    };
    const gl = vergeB[track.isBridge(i) ? 'base' : surfaceOf(track.sideL[i])];
    const gr = vergeB[track.isBridge(i) ? 'base' : surfaceOf(track.sideR[i])];
    strip(gl, 0, 1);
    strip(gl, 1, 2);
    strip(gr, 3, 4);
    strip(gr, 4, 5);
    prevRow = nextRow;
  }
  const vergeTex =
    theme.vergeTex === 'sand'
      ? sandTexture()
      : theme.vergeTex === 'gravel'
        ? gravelTexture()
        : theme.vergeTex === 'nightGrass'
          ? grassTexture('night')
          : grassTexture(theme.vergeTex === 'grassStripe' ? 'stripe' : 'plain');
  const vergeMat = lambert({ map: vergeTex, vertexColors: true }, night);
  group.add(new THREE.Mesh(vergeB.base.build(), vergeMat));
  if (vergeB.sand.count > 0) group.add(new THREE.Mesh(vergeB.sand.build(), lambert({ map: sandTexture(), vertexColors: true }, night)));
  if (vergeB.pave.count > 0) group.add(new THREE.Mesh(vergeB.pave.build(), lambert({ map: pavementTexture(), vertexColors: true }, night)));

  // skirts under the corridor edge (hide gaps to terrain)
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    for (const side of [-1, 1]) {
      const di = side * (track.hw[i] + (side < 0 ? track.vl[i] : track.vr[i]));
      const dj = side * (track.hw[j] + (side < 0 ? track.vl[j] : track.vr[j]));
      const depth = track.isBridge(i) ? 2.4 : 4;
      const a = P(i, di, -0.05);
      const b = P(j, dj, -0.05);
      const c = P(j, dj, -depth);
      const d = P(i, di, -depth);
      const ia = skirt.v(a[0], a[1], a[2], 0, 0, 0.7);
      const ib = skirt.v(b[0], b[1], b[2], 1, 0, 0.7);
      const ic = skirt.v(c[0], c[1], c[2], 1, 1, 0.5);
      const id = skirt.v(d[0], d[1], d[2], 0, 1, 0.5);
      if (side < 0) skirt.quad(ib, ia, id, ic);
      else skirt.quad(ia, ib, ic, id);
    }
  }
  const skirtMat = lambert(
    { map: track.def.id === 'midnight' ? rockTexture(true) : gravelTexture(), vertexColors: true, side: THREE.DoubleSide },
    night,
  );
  group.add(new THREE.Mesh(skirt.build(), skirtMat));

  // ---------------------------------------------------------------- kerbs
  if (def.kerbs) {
    const kerb = new GeoBuilder();
    const thr = 1 / 260;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (track.noKerb(i) || track.isTunnel(i) || track.isBridge(i)) continue;
      const on = Math.abs(track.curv[i]) > thr && Math.abs(track.curv[j]) > thr;
      if (!on) continue;
      for (const side of [-1, 1]) {
        const w = 1.3;
        const a0 = P(i, side * (track.hw[i] - 0.25), 0.04);
        const a1 = P(i, side * (track.hw[i] + w), 0.04);
        const b0 = P(j, side * (track.hw[j] - 0.25), 0.04);
        const b1 = P(j, side * (track.hw[j] + w), 0.04);
        const vi = track.s[i] / 4;
        const vj = vi + (j === 0 ? track.length - track.s[i] : track.s[j] - track.s[i]) / 4;
        const ia0 = kerb.v(a0[0], a0[1], a0[2], 0, vi);
        const ia1 = kerb.v(a1[0], a1[1], a1[2], 1, vi);
        const ib0 = kerb.v(b0[0], b0[1], b0[2], 0, vj);
        const ib1 = kerb.v(b1[0], b1[1], b1[2], 1, vj);
        if (side > 0) kerb.quad(ia0, ia1, ib1, ib0);
        else kerb.quad(ia1, ia0, ib0, ib1);
      }
    }
    const kerbMat = lambert(
      { map: kerbTexture(), vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 },
      night,
    );
    group.add(new THREE.Mesh(kerb.build(), kerbMat));
  }

  // ---------------------------------------------------------------- walls
  const walls: Record<string, GeoBuilder> = {
    concrete: new GeoBuilder(),
    fence: new GeoBuilder(),
    armco: new GeoBuilder(),
    rock: new GeoBuilder(),
    railing: new GeoBuilder(),
    tyres: new GeoBuilder(),
    top: new GeoBuilder(),
  };
  const H = def.wallHeight;
  const wallQuad = (g: GeoBuilder, side: number, a0: number[], a1: number[], b0: number[], b1: number[], u0: number, u1: number, v0: number, v1: number, c = 1) => {
    // a = sample i (bottom a0, top a1), b = sample j
    const ia0 = g.v(a0[0], a0[1], a0[2], u0, v0, c);
    const ib0 = g.v(b0[0], b0[1], b0[2], u1, v0, c);
    const ib1 = g.v(b1[0], b1[1], b1[2], u1, v1, c);
    const ia1 = g.v(a1[0], a1[1], a1[2], u0, v1, c);
    if (side < 0) g.quad(ia0, ib0, ib1, ia1);
    else g.quad(ib0, ia0, ia1, ib1);
  };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (track.isTunnel(i) && track.isTunnel(j)) continue;
    const sLen = j === 0 ? track.length - track.s[i] : track.s[j] - track.s[i];
    for (const side of [-1, 1]) {
      const type: WallType = side < 0 ? track.wallTypeL(i) : track.wallTypeR(i);
      if (type === 'none') continue;
      const di = side * (track.hw[i] + (side < 0 ? track.vl[i] : track.vr[i]));
      const dj = side * (track.hw[j] + (side < 0 ? track.vl[j] : track.vr[j]));
      const u0 = track.s[i] / 8;
      const u1 = u0 + sLen / 8;
      const sh = shade(i);
      if (type === 'rock') {
        // rock height eases in/out over ~20 m at the ends of a run so no thin edge sticks up
        const runT = (k: number) => {
          const typeAt = (q: number) => (side < 0 ? track.wallTypeL((q + n) % n) : track.wallTypeR((q + n) % n));
          let d = 0;
          while (d < 10 && typeAt(k - d - 1) === 'rock' && typeAt(k + d + 1) === 'rock') d++;
          return smoothstep(0, 10, d) * 0.85 + 0.15;
        };
        const hA = (7 + Math.sin(i * 0.37) * 2 + Math.sin(i * 0.11) * 2.5) * runT(i);
        const hB = (7 + Math.sin(j * 0.37) * 2 + Math.sin(j * 0.11) * 2.5) * runT(j);
        const lean = 3.2;
        const a0 = P(i, di, -1);
        const b0 = P(j, dj, -1);
        const a1 = P(i, di + side * lean, hA);
        const b1 = P(j, dj + side * lean, hB);
        wallQuad(walls.rock, side, a0, a1, b0, b1, track.s[i] / 12, (track.s[i] + sLen) / 12, 0, hA / 12, sh);
        // upper slope back into terrain
        const a2 = P(i, di + side * (lean + 9), hA * 1.85);
        const b2 = P(j, dj + side * (lean + 9), hB * 1.85);
        wallQuad(walls.rock, side, a1, a2, b1, b2, track.s[i] / 12, (track.s[i] + sLen) / 12, hA / 12, (hA + 10) / 12, sh * 0.9);
        continue;
      }
      if (type === 'armco') {
        const a0 = P(i, di, 0.35);
        const b0 = P(j, dj, 0.35);
        const a1 = P(i, di, 0.95);
        const b1 = P(j, dj, 0.95);
        wallQuad(walls.armco, side, a0, a1, b0, b1, u0 * 2, u1 * 2, 0, 1, sh);
        // posts every 4 m
        if (i % 2 === 0) {
          const p = P(i, di + side * 0.15, 0);
          const m = new THREE.Matrix4().makeTranslation(p[0], p[1] + 0.35, p[2]);
          walls.top.box(m, 0.14, 0.9, 0.14, 0.45 * sh);
        }
        continue;
      }
      const wallH = type === 'railing' ? 0.55 : type === 'tyres' ? 1.0 : H;
      const a0 = P(i, di, -0.8);
      const b0 = P(j, dj, -0.8);
      const a1 = P(i, di, wallH);
      const b1 = P(j, dj, wallH);
      const g = type === 'tyres' ? walls.tyres : walls.concrete;
      wallQuad(g, side, a0, a1, b0, b1, u0, u1, 0, 1, sh);
      // top cap + back face
      const th = 0.45 * side;
      const a2 = P(i, di + th, wallH);
      const b2 = P(j, dj + th, wallH);
      const a3 = P(i, di + th, -0.8);
      const b3 = P(j, dj + th, -0.8);
      wallQuad(walls.top, side, a1, a2, b1, b2, 0, 1, 0, 1, 0.85 * sh);
      wallQuad(g, -side, a3, a2, b3, b2, u0, u1, 0, 1, 0.8 * sh);
      if (type === 'fence') {
        const f0 = P(i, di + th * 0.5, wallH);
        const g0 = P(j, dj + th * 0.5, wallH);
        const f1 = P(i, di + th * 0.5 + side * 0.6, wallH + 3.6);
        const g1 = P(j, dj + th * 0.5 + side * 0.6, wallH + 3.6);
        wallQuad(walls.fence, side, f0, f1, g0, g1, track.s[i] / 3, (track.s[i] + sLen) / 3, 0, 1.2, 1);
        if (i % 4 === 0) {
          const p = P(i, di + th * 0.5 + side * 0.3, wallH + 1.8);
          const m = new THREE.Matrix4().makeTranslation(p[0], p[1], p[2]);
          m.multiply(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(track.tx[i], 0, track.tz[i]).normalize(), side * 0.16));
          walls.top.box(m, 0.16, 3.7, 0.16, 0.6);
        }
      }
      if (type === 'railing') {
        const f0 = P(i, di + th * 0.5, wallH);
        const g0 = P(j, dj + th * 0.5, wallH);
        const f1 = P(i, di + th * 0.5, wallH + 0.8);
        const g1 = P(j, dj + th * 0.5, wallH + 0.8);
        wallQuad(walls.railing, side, f0, f1, g0, g1, track.s[i] / 2, (track.s[i] + sLen) / 2, 0, 1, 1);
      }
    }
  }
  const wallStripe = def.id === 'sunshine' ? 'blue' : 'hazard';
  const addMesh = (g: GeoBuilder, mat: THREE.Material, name: string) => {
    if (g.count === 0) return;
    const m = new THREE.Mesh(g.build(), mat);
    m.name = name;
    group.add(m);
  };
  addMesh(walls.concrete, lambert({ map: concreteWallTexture(wallStripe), vertexColors: true, side: THREE.DoubleSide }, night), 'wall');
  addMesh(walls.tyres, lambert({ map: concreteWallTexture('none'), vertexColors: true, color: 0x333344, side: THREE.DoubleSide }, night), 'tyres');
  addMesh(walls.top, lambert({ color: 0xc8c8d0, vertexColors: true }, night), 'walltop');
  addMesh(walls.armco, lambert({ map: armcoTexture(), vertexColors: true, side: THREE.DoubleSide }, night), 'armco');
  addMesh(walls.rock, lambert({ map: rockTexture(night), vertexColors: true, side: THREE.DoubleSide }, night), 'rockwall');
  addMesh(walls.fence, lambert({ map: fenceTexture(), alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true }, night), 'fence');
  addMesh(walls.railing, lambert({ map: railingTexture(), alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true }, night), 'railing');

  // ---------------------------------------------------------------- tunnels
  buildTunnels(track, group, P, night);
  // ---------------------------------------------------------------- bridges
  buildBridges(track, group, P, night);

  // ---------------------------------------------------------------- start line + grid
  const line = new GeoBuilder();
  const tmp = new THREE.Vector3();
  const PS = (s: number, d: number, dy: number): [number, number, number] => {
    track.pointAt(s, d, tmp);
    return [tmp.x, tmp.y + dy, tmp.z];
  };
  {
    const hw = track.hw[0];
    const reps = Math.round((hw * 2) / 1.5) / 4;
    const a0 = PS(-3, -hw, 0.03);
    const a1 = PS(-3, hw, 0.03);
    const b0 = PS(0, -hw, 0.03);
    const b1 = PS(0, hw, 0.03);
    const ia0 = line.v(a0[0], a0[1], a0[2], 0, 0);
    const ia1 = line.v(a1[0], a1[1], a1[2], reps, 0);
    const ib1 = line.v(b1[0], b1[1], b1[2], reps, 0.5);
    const ib0 = line.v(b0[0], b0[1], b0[2], 0, 0.5);
    line.quad(ia0, ia1, ib1, ib0);
  }
  const lineMat = lambert(
    { map: checkerTexture(), polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, vertexColors: true },
    night,
  );
  group.add(new THREE.Mesh(line.build(), lineMat));

  const grid = new GeoBuilder();
  for (let slot = 0; slot < 8; slot++) {
    const row = Math.floor(slot / 2);
    const col = slot % 2;
    const s = track.length - def.gridBack - row * 10 - col * 5 + 2.2;
    const d = (col === 0 ? -1 : 1) * track.hw[0] * 0.33;
    const a0 = PS(s, d - 1.2, 0.03);
    const a1 = PS(s, d + 1.2, 0.03);
    const b0 = PS(s - 0.35, d - 1.2, 0.03);
    const b1 = PS(s - 0.35, d + 1.2, 0.03);
    const q = [grid.v(b0[0], b0[1], b0[2]), grid.v(b1[0], b1[1], b1[2]), grid.v(a1[0], a1[1], a1[2]), grid.v(a0[0], a0[1], a0[2])];
    grid.quad(q[0], q[1], q[2], q[3]);
  }
  const gridMat = lambert({ color: 0xf0f0f0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }, night);
  group.add(new THREE.Mesh(grid.build(), gridMat));

  return group;
}

type PFn = (i: number, d: number, dy?: number) => [number, number, number];

function runs(track: Track, pred: (i: number) => boolean): [number, number][] {
  const n = track.n;
  const out: [number, number][] = [];
  let start = -1;
  // find a sample where pred is false to start scanning (handles wrap)
  let base = 0;
  while (base < n && pred(base)) base++;
  if (base === n) return [[0, n]];
  for (let k = 0; k <= n; k++) {
    const i = (base + k) % n;
    const on = k < n && pred(i);
    if (on && start < 0) start = base + k;
    if (!on && start >= 0) {
      out.push([start, base + k]);
      start = -1;
    }
  }
  return out;
}

function buildTunnels(track: Track, group: THREE.Group, P: PFn, night: boolean): void {
  const n = track.n;
  const inner = new GeoBuilder();
  const shell = new GeoBuilder();
  const portal = new GeoBuilder();
  const lamps = new GeoBuilder();
  const tunnelRuns = runs(track, (i) => track.isTunnel(i));
  for (const [a, b] of tunnelRuns) {
    const prof = (i: number) => {
      const wl = -(track.hw[i] + track.vl[i]);
      const wr = track.hw[i] + track.vr[i];
      return {
        inner: [
          [wl, -0.8],
          [wl, 4.8],
          [wl * 0.62, 7.0],
          [0, 7.7],
          [wr * 0.62, 7.0],
          [wr, 4.8],
          [wr, -0.8],
        ],
        outer: [
          [wl - 34, -6],
          [wl - 9, 9],
          [wl * 0.4, 14],
          [0, 15],
          [wr * 0.4, 14],
          [wr + 9, 9],
          [wr + 34, -6],
        ],
      };
    };
    const ringI: number[][] = [];
    const ringO: number[][] = [];
    for (let k = a; k <= b; k++) {
      const i = k % n;
      const p = prof(i);
      const s = track.s[i] + (k >= n ? track.length : 0);
      ringI.push(
        p.inner.map(([d, h], q) => {
          const v = P(i, d, h);
          return inner.v(v[0], v[1], v[2], s / 8, q / 2, 0.75);
        }),
      );
      ringO.push(
        p.outer.map(([d, h], q) => {
          const v = P(i, d, h);
          return shell.v(v[0], v[1], v[2], s / 12, q, q === 0 || q === 6 ? 0.8 : 1);
        }),
      );
      // ceiling lamps
      if (k % 5 === 0) {
        for (const f of [-0.42, 0.42]) {
          const v = P(i, f * (track.hw[i] + 2), 6.6);
          const m = new THREE.Matrix4().makeTranslation(v[0], v[1], v[2]);
          m.multiply(new THREE.Matrix4().makeRotationY(Math.atan2(track.tx[i], track.tz[i])));
          lamps.box(m, 0.5, 0.18, 2.2, 1);
        }
      }
    }
    for (let r = 0; r < ringI.length - 1; r++) {
      for (let q = 0; q < 6; q++) {
        inner.quad(ringI[r][q + 1], ringI[r][q], ringI[r + 1][q], ringI[r + 1][q + 1]);
        shell.quad(ringO[r][q], ringO[r][q + 1], ringO[r + 1][q + 1], ringO[r + 1][q]);
      }
    }
    // portals at both ends
    for (const end of [a, b]) {
      const i = end % n;
      const p = prof(i);
      const ids: number[] = [];
      const ods: number[] = [];
      for (let q = 0; q < 7; q++) {
        const vi = P(i, p.inner[q][0], p.inner[q][1]);
        const vo = P(i, p.outer[q][0], p.outer[q][1]);
        ids.push(portal.v(vi[0], vi[1], vi[2], q / 3, 0));
        ods.push(portal.v(vo[0], vo[1], vo[2], q / 3, 2));
      }
      for (let q = 0; q < 6; q++) {
        if (end === a) portal.quad(ids[q], ods[q], ods[q + 1], ids[q + 1]);
        else portal.quad(ids[q + 1], ods[q + 1], ods[q], ids[q]);
      }
    }
  }
  if (inner.count) {
    group.add(new THREE.Mesh(inner.build(), lambert({ map: tunnelTexture(), vertexColors: true, side: THREE.DoubleSide }, night)));
    group.add(new THREE.Mesh(shell.build(), lambert({ map: rockTexture(night), vertexColors: true, side: THREE.DoubleSide }, night)));
    group.add(new THREE.Mesh(portal.build(), lambert({ map: concreteWallTexture('hazard'), side: THREE.DoubleSide }, night)));
    group.add(new THREE.Mesh(lamps.build(), new THREE.MeshBasicMaterial({ color: 0xffb040 })));
  }
}

function buildBridges(track: Track, group: THREE.Group, P: PFn, night: boolean): void {
  const n = track.n;
  const deck = new GeoBuilder();
  const piers = new GeoBuilder();
  const bridgeRuns = runs(track, (i) => track.isBridge(i));
  for (const [a, b] of bridgeRuns) {
    for (let k = a; k < b; k++) {
      const i = k % n;
      const j = (k + 1) % n;
      const ext = 0.5;
      for (const side of [-1, 1]) {
        const di = side * (track.hw[i] + (side < 0 ? track.vl[i] : track.vr[i]) + ext);
        const dj = side * (track.hw[j] + (side < 0 ? track.vl[j] : track.vr[j]) + ext);
        const a0 = P(i, di, -2.6);
        const a1 = P(i, di, 0.0);
        const b0 = P(j, dj, -2.6);
        const b1 = P(j, dj, 0.0);
        const q = [deck.v(a0[0], a0[1], a0[2], 0, 0), deck.v(b0[0], b0[1], b0[2], 1, 0), deck.v(b1[0], b1[1], b1[2], 1, 1), deck.v(a1[0], a1[1], a1[2], 0, 1)];
        if (side < 0) deck.quad(q[1], q[0], q[3], q[2]);
        else deck.quad(q[0], q[1], q[2], q[3]);
      }
      // underside
      const wl = -(track.hw[i] + track.vl[i] + ext);
      const wr = track.hw[i] + track.vr[i] + ext;
      const wlj = -(track.hw[j] + track.vl[j] + ext);
      const wrj = track.hw[j] + track.vr[j] + ext;
      const u0 = P(i, wl, -2.6);
      const u1 = P(i, wr, -2.6);
      const v0 = P(j, wlj, -2.6);
      const v1 = P(j, wrj, -2.6);
      const q = [deck.v(u0[0], u0[1], u0[2]), deck.v(u1[0], u1[1], u1[2]), deck.v(v1[0], v1[1], v1[2]), deck.v(v0[0], v0[1], v0[2])];
      deck.quad(q[3], q[2], q[1], q[0]);
      // piers every 36 m
      if (k % 18 === 9 && k > a + 4 && k < b - 4) {
        const c = P(i, 0, -2.6);
        const depth = c[1] + 14;
        const m = new THREE.Matrix4().makeTranslation(c[0], c[1] - depth / 2, c[2]);
        m.multiply(new THREE.Matrix4().makeRotationY(Math.atan2(track.tx[i], track.tz[i])));
        const w = (track.hw[i] + Math.max(track.vl[i], track.vr[i])) * 2 - 4;
        piers.box(m, w * 0.35, depth, 3.2, 0.9, 4);
        const m2 = m.clone().multiply(new THREE.Matrix4().makeTranslation(w * 0.33, 0, 0));
        piers.box(m2, 2.2, depth, 2.2, 0.85, 4);
        const m3 = m.clone().multiply(new THREE.Matrix4().makeTranslation(-w * 0.33, 0, 0));
        piers.box(m3, 2.2, depth, 2.2, 0.85, 4);
      }
    }
  }
  if (deck.count) {
    const mat = lambert({ map: concreteWallTexture('none'), vertexColors: true, side: THREE.DoubleSide }, night);
    group.add(new THREE.Mesh(deck.build(), mat));
    group.add(new THREE.Mesh(piers.build(), lambert({ map: concreteWallTexture('none'), vertexColors: true }, night)));
  }
}

/** Compute a smoothed 0..1 indicator around tunnel portals, exposed for lighting the cars. */
export function tunnelFactorAt(track: Track, i: number): number {
  const n = track.n;
  let m = 0;
  for (let k = -5; k <= 5; k++) if (track.isTunnel((i + k + n) % n)) m++;
  return clamp(m / 11, 0, 1) * smoothstep(0, 1, 1);
}
