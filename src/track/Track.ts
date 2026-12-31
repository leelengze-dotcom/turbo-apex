import * as THREE from 'three';
import { clamp, DEG, lerp } from '../core/math';
import {
  FLAG_BRIDGE,
  FLAG_NOKERB,
  FLAG_PIT,
  FLAG_TUNNEL,
  WALL_TYPES,
  type SegmentDef,
  type TrackDef,
  type WallType,
} from './TrackDef';

export const SPACING = 2;

/** Result of projecting a world point onto the track. Reused to avoid allocation. */
export class TrackPos {
  i = 0;
  t = 0;
  s = 0;
  d = 0;
  y = 0;
  hw = 8;
  vl = 4;
  vr = 4;
  bank = 0;
  tx = 0;
  ty = 0;
  tz = 1;
  rx = -1;
  rz = 0;
  flags = 0;
  dist2 = 0;
}

export class Track {
  readonly def: TrackDef;
  n = 0;
  length = 0;
  px!: Float32Array;
  py!: Float32Array;
  pz!: Float32Array;
  tx!: Float32Array;
  ty!: Float32Array;
  tz!: Float32Array;
  rx!: Float32Array;
  rz!: Float32Array;
  bank!: Float32Array;
  s!: Float32Array;
  hw!: Float32Array;
  vl!: Float32Array;
  vr!: Float32Array;
  curv!: Float32Array;
  flags!: Uint8Array;
  wallL!: Uint8Array;
  wallR!: Uint8Array;
  seg!: Uint16Array;
  sideL: string[] = [];
  sideR: string[] = [];
  /** Racing line lateral offsets and AI reference speed limits (m/s). */
  line!: Float32Array;
  speedLimit!: Float32Array;
  closureError = 0;
  minX = 0;
  maxX = 0;
  minZ = 0;
  maxZ = 0;
  /** s at the start of each segment. */
  segStart: number[] = [];

  constructor(def: TrackDef) {
    this.def = def;
    this.build();
    this.computeRacingLine();
  }

  // ---------------------------------------------------------------------------
  private segLen(sg: SegmentDef): number {
    if (sg.arc) return Math.abs(sg.arc[0] * sg.arc[1] * DEG);
    return sg.len ?? 0;
  }

  private integrate(segs: SegmentDef[]): { xs: Float64Array; zs: Float64Array; segOf: Int32Array; count: number; err: [number, number] } {
    // 1 m curvature steps
    const ks: number[] = [];
    const segOf: number[] = [];
    segs.forEach((sg, i) => {
      const len = Math.max(1, Math.round(this.segLen(sg)));
      const k = sg.arc ? Math.sign(sg.arc[1]) / sg.arc[0] : 0;
      // exact angle per step for arcs so total heading is preserved after rounding
      const kk = sg.arc ? (sg.arc[1] * DEG) / len : 0;
      for (let j = 0; j < len; j++) {
        ks.push(sg.arc ? kk : k);
        segOf.push(i);
      }
    });
    const n = ks.length;
    // smooth curvature with circular box filter (x2) -> clothoid-like transitions
    let k1 = Float64Array.from(ks);
    for (let pass = 0; pass < 3; pass++) {
      const r = 9;
      const out = new Float64Array(n);
      let acc = 0;
      for (let j = -r; j <= r; j++) acc += k1[(j + n) % n];
      for (let i = 0; i < n; i++) {
        out[i] = acc / (2 * r + 1);
        acc += k1[(i + r + 1) % n] - k1[(i - r + n) % n];
      }
      k1 = out;
    }
    const xs = new Float64Array(n + 1);
    const zs = new Float64Array(n + 1);
    let h = this.def.startHeading * DEG;
    for (let i = 0; i < n; i++) {
      const hm = h + k1[i] * 0.5;
      xs[i + 1] = xs[i] + Math.sin(hm);
      zs[i + 1] = zs[i] + Math.cos(hm);
      h += k1[i];
    }
    return { xs, zs, segOf: Int32Array.from(segOf), count: n, err: [xs[n] - xs[0], zs[n] - zs[0]] };
  }

  private build(): void {
    const def = this.def;
    const segs = def.segments.map((s) => ({ ...s }));
    const total = segs.reduce((a, s) => a + (s.arc ? s.arc[1] : 0), 0);
    if (Math.abs(Math.abs(total) - 360) > 0.01) console.warn(`[track ${def.id}] total turn ${total} deg`);
    // closure solve using adjustable straights
    const adj = segs.map((s, i) => (s.adjust ? i : -1)).filter((i) => i >= 0);
    let res = this.integrate(segs);
    if (adj.length >= 2) {
      for (let it = 0; it < 4; it++) {
        const dirs = adj.slice(0, 2).map((si) => {
          // direction of straight si: heading at its first metre
          const first = res.segOf.indexOf(si);
          const a = Math.max(0, first + 2);
          const dx = res.xs[a + 1] - res.xs[a];
          const dz = res.zs[a + 1] - res.zs[a];
          const l = Math.hypot(dx, dz) || 1;
          return [dx / l, dz / l];
        });
        const [ex, ez] = res.err;
        // solve da*dirA + db*dirB = -err
        const [ax, az] = dirs[0];
        const [bx, bz] = dirs[1];
        const det = ax * bz - az * bx;
        if (Math.abs(det) < 1e-4) break;
        const da = (-ex * bz + ez * bx) / det;
        const db = (-ax * ez + az * ex) / det;
        segs[adj[0]].len = Math.max(4, (segs[adj[0]].len ?? 0) + da);
        segs[adj[1]].len = Math.max(4, (segs[adj[1]].len ?? 0) + db);
        res = this.integrate(segs);
      }
    }
    const { xs, zs, segOf, count } = res;
    const [ex, ez] = res.err;
    this.closureError = Math.hypot(ex, ez);
    if (this.closureError > 3) console.warn(`[track ${def.id}] closure error ${this.closureError.toFixed(1)}m`);
    // distribute residual closure error
    for (let i = 0; i <= count; i++) {
      xs[i] -= (ex * i) / count;
      zs[i] -= (ez * i) / count;
    }
    // resample every SPACING metres
    const n = Math.floor(count / SPACING);
    this.n = n;
    const A = () => new Float32Array(n);
    this.px = A();
    this.py = A();
    this.pz = A();
    this.tx = A();
    this.ty = A();
    this.tz = A();
    this.rx = A();
    this.rz = A();
    this.bank = A();
    this.s = A();
    this.hw = A();
    this.vl = A();
    this.vr = A();
    this.curv = A();
    this.flags = new Uint8Array(n);
    this.wallL = new Uint8Array(n);
    this.wallR = new Uint8Array(n);
    this.seg = new Uint16Array(n);
    for (let i = 0; i < n; i++) {
      const j = Math.round((i * count) / n);
      this.px[i] = xs[j];
      this.pz[i] = zs[j];
      this.seg[i] = segOf[Math.min(count - 1, j)];
    }
    // arc length
    let acc = 0;
    for (let i = 0; i < n; i++) {
      this.s[i] = acc;
      const k = (i + 1) % n;
      acc += Math.hypot(this.px[k] - this.px[i], this.pz[k] - this.pz[i]);
    }
    this.length = acc;
    // segment start positions
    this.segStart = segs.map(() => -1);
    for (let i = 0; i < n; i++) if (this.segStart[this.seg[i]] < 0) this.segStart[this.seg[i]] = this.s[i];

    // per-segment attributes with carry-over
    let w = def.width;
    let vl = def.vergeL;
    let vr = def.vergeR;
    let wl: WallType = def.wallL;
    let wr: WallType = def.wallR;
    let left = 'default';
    let right = 'default';
    const segAttr = segs.map((sg) => {
      if (sg.w !== undefined) w = sg.w;
      if (sg.vl !== undefined) vl = sg.vl;
      if (sg.vr !== undefined) vr = sg.vr;
      if (sg.wl !== undefined) wl = sg.wl;
      if (sg.wr !== undefined) wr = sg.wr;
      if (sg.left !== undefined) left = sg.left;
      if (sg.right !== undefined) right = sg.right;
      let f = 0;
      for (const t of sg.tags ?? []) {
        if (t === 'tunnel') f |= FLAG_TUNNEL;
        if (t === 'bridge') f |= FLAG_BRIDGE;
        if (t === 'nokerb') f |= FLAG_NOKERB;
        if (t === 'pit') f |= FLAG_PIT;
      }
      return { w, vl, vr, wl, wr, left, right, f, bank: sg.bank ?? 1 };
    });
    const rawW = new Float32Array(n);
    const rawVl = new Float32Array(n);
    const rawVr = new Float32Array(n);
    const rawBankMul = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = segAttr[this.seg[i]];
      rawW[i] = a.w / 2;
      rawVl[i] = a.vl;
      rawVr[i] = a.vr;
      rawBankMul[i] = a.bank;
      this.flags[i] = a.f;
      this.wallL[i] = WALL_TYPES.indexOf(a.wl);
      this.wallR[i] = WALL_TYPES.indexOf(a.wr);
      this.sideL[i] = a.left;
      this.sideR[i] = a.right;
    }
    const smooth = (src: Float32Array, r: number, passes = 2): Float32Array => {
      let a = src;
      for (let p = 0; p < passes; p++) {
        const out = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          let sum = 0;
          for (let j = -r; j <= r; j++) sum += a[(i + j + n) % n];
          out[i] = sum / (2 * r + 1);
        }
        a = out;
      }
      return a;
    };
    this.hw = smooth(rawW, 8);
    this.vl = smooth(rawVl, 6);
    this.vr = smooth(rawVr, 6);
    const bankMul = smooth(rawBankMul, 10);

    // elevation keys at segment ends (Hermite through keys, periodic)
    const keys: { s: number; h: number }[] = [];
    segs.forEach((sg, i) => {
      if (sg.h === undefined) return;
      const nextStart = i + 1 < segs.length ? this.segStart[i + 1] : this.length;
      keys.push({ s: nextStart >= 0 ? nextStart : this.length, h: sg.h });
    });
    if (keys.length === 0) keys.push({ s: 0, h: 0 });
    keys.sort((a, b) => a.s - b.s);
    const K = keys.length;
    const L = this.length;
    const keyAt = (k: number) => {
      const m = ((k % K) + K) % K;
      const wraps = Math.floor(k / K);
      return { s: keys[m].s + wraps * L, h: keys[m].h };
    };
    for (let i = 0; i < n; i++) {
      const s = this.s[i];
      if (K === 1) {
        this.py[i] = keys[0].h;
        continue;
      }
      // find k with key(k).s <= s < key(k+1).s
      let k = K - 1;
      for (let q = -1; q < K; q++) {
        const a = keyAt(q);
        const b = keyAt(q + 1);
        if (s >= a.s && s < b.s) {
          k = q;
          break;
        }
      }
      const p0 = keyAt(k - 1);
      const p1 = keyAt(k);
      const p2 = keyAt(k + 1);
      const p3 = keyAt(k + 2);
      const ds = p2.s - p1.s;
      const m1 = ((p2.h - p0.h) / (p2.s - p0.s)) * ds;
      const m2 = ((p3.h - p1.h) / (p3.s - p1.s)) * ds;
      const t = clamp((s - p1.s) / ds, 0, 1);
      const t2 = t * t;
      const t3 = t2 * t;
      this.py[i] = (2 * t3 - 3 * t2 + 1) * p1.h + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2.h + (t3 - t2) * m2;
    }

    // tangents, right vectors, curvature
    const head = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i - 1 + n) % n;
      const b = (i + 1) % n;
      let dx = this.px[b] - this.px[a];
      let dy = this.py[b] - this.py[a];
      let dz = this.pz[b] - this.pz[a];
      const l = Math.hypot(dx, dy, dz) || 1;
      dx /= l;
      dy /= l;
      dz /= l;
      this.tx[i] = dx;
      this.ty[i] = dy;
      this.tz[i] = dz;
      const hl = Math.hypot(dx, dz) || 1;
      this.rx[i] = -dz / hl;
      this.rz[i] = dx / hl;
      head[i] = Math.atan2(dx, dz);
    }
    const rawCurv = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i - 2 + n) % n;
      const b = (i + 2) % n;
      let dh = head[b] - head[a];
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      rawCurv[i] = dh / (4 * SPACING);
    }
    this.curv = smooth(rawCurv, 3, 1);
    const rawBank = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      rawBank[i] = clamp(this.curv[i] * def.bankK, -def.maxBank, def.maxBank) * DEG * bankMul[i];
    }
    this.bank = smooth(rawBank, 12, 2);

    this.minX = Infinity;
    this.maxX = -Infinity;
    this.minZ = Infinity;
    this.maxZ = -Infinity;
    for (let i = 0; i < n; i++) {
      this.minX = Math.min(this.minX, this.px[i]);
      this.maxX = Math.max(this.maxX, this.px[i]);
      this.minZ = Math.min(this.minZ, this.pz[i]);
      this.maxZ = Math.max(this.maxZ, this.pz[i]);
    }
  }

  // ---------------------------------------------------------------------------
  wallTypeL(i: number): WallType {
    return WALL_TYPES[this.wallL[i]];
  }
  wallTypeR(i: number): WallType {
    return WALL_TYPES[this.wallR[i]];
  }

  /** Nearest sample index for arc length s. */
  indexAt(s: number): number {
    const L = this.length;
    s = ((s % L) + L) % L;
    let i = Math.min(this.n - 1, Math.floor((s / L) * this.n));
    while (i > 0 && this.s[i] > s) i--;
    while (i < this.n - 1 && this.s[i + 1] <= s) i++;
    return i;
  }

  /** Project world (x,z) onto the track; hint = previous sample index or -1. */
  project(x: number, z: number, hint: number, out: TrackPos): TrackPos {
    const n = this.n;
    let best = -1;
    let bestD = Infinity;
    let bestT = 0;
    const scan = (from: number, to: number, step: number) => {
      for (let k = from; k <= to; k += step) {
        const i = ((k % n) + n) % n;
        const j = (i + 1) % n;
        const ax = this.px[i];
        const az = this.pz[i];
        const dx = this.px[j] - ax;
        const dz = this.pz[j] - az;
        const l2 = dx * dx + dz * dz || 1;
        let t = ((x - ax) * dx + (z - az) * dz) / l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = ax + dx * t - x;
        const qz = az + dz * t - z;
        const d2 = qx * qx + qz * qz;
        if (d2 < bestD) {
          bestD = d2;
          best = i;
          bestT = t;
        }
      }
    };
    if (hint >= 0) scan(hint - 14, hint + 14, 1);
    if (best < 0 || bestD > 45 * 45) {
      bestD = Infinity;
      scan(0, n - 1, 1);
    }
    const i = best;
    const j = (i + 1) % n;
    const t = bestT;
    const cx = lerp(this.px[i], this.px[j], t);
    const cz = lerp(this.pz[i], this.pz[j], t);
    const cy = lerp(this.py[i], this.py[j], t);
    let rx = lerp(this.rx[i], this.rx[j], t);
    let rz = lerp(this.rz[i], this.rz[j], t);
    const rl = Math.hypot(rx, rz) || 1;
    rx /= rl;
    rz /= rl;
    const d = (x - cx) * rx + (z - cz) * rz;
    const bank = lerp(this.bank[i], this.bank[j], t);
    const sj = j === 0 ? this.length : this.s[j];
    out.i = i;
    out.t = t;
    out.s = lerp(this.s[i], sj, t);
    out.d = d;
    out.bank = bank;
    out.y = cy + d * Math.tan(bank);
    out.hw = lerp(this.hw[i], this.hw[j], t);
    out.vl = lerp(this.vl[i], this.vl[j], t);
    out.vr = lerp(this.vr[i], this.vr[j], t);
    out.tx = lerp(this.tx[i], this.tx[j], t);
    out.ty = lerp(this.ty[i], this.ty[j], t);
    out.tz = lerp(this.tz[i], this.tz[j], t);
    out.rx = rx;
    out.rz = rz;
    out.flags = this.flags[t < 0.5 ? i : j];
    out.dist2 = bestD;
    return out;
  }

  /** World point at arc length s and lateral offset d (on the banked surface plane). */
  pointAt(s: number, d: number, out: THREE.Vector3): THREE.Vector3 {
    const L = this.length;
    s = ((s % L) + L) % L;
    const i = this.indexAt(s);
    const j = (i + 1) % this.n;
    const sj = j === 0 ? L : this.s[j];
    const t = clamp((s - this.s[i]) / Math.max(0.001, sj - this.s[i]), 0, 1);
    let rx = lerp(this.rx[i], this.rx[j], t);
    let rz = lerp(this.rz[i], this.rz[j], t);
    const rl = Math.hypot(rx, rz) || 1;
    rx /= rl;
    rz /= rl;
    const bank = lerp(this.bank[i], this.bank[j], t);
    out.set(
      lerp(this.px[i], this.px[j], t) + rx * d,
      lerp(this.py[i], this.py[j], t) + d * Math.tan(bank),
      lerp(this.pz[i], this.pz[j], t) + rz * d,
    );
    return out;
  }

  /** Heading (radians, rotation.y convention) of the track at s. */
  headingAt(s: number): number {
    const i = this.indexAt(s);
    return Math.atan2(this.tx[i], this.tz[i]);
  }

  // ---------------------------------------------------------------------------
  /** Minimum-curvature racing line + reference speed profile for AI. */
  private computeRacingLine(): void {
    const n = this.n;
    const o = new Float32Array(n);
    const margin = 2.6;
    const X = new Float32Array(n);
    const Z = new Float32Array(n);
    const update = () => {
      for (let i = 0; i < n; i++) {
        X[i] = this.px[i] + this.rx[i] * o[i];
        Z[i] = this.pz[i] + this.rz[i] * o[i];
      }
    };
    for (const K of [24, 12, 6]) {
      for (let it = 0; it < 120; it++) {
        update();
        for (let i = 0; i < n; i++) {
          const a = (i - K + n) % n;
          const b = (i + K) % n;
          const mx = (X[a] + X[b]) * 0.5;
          const mz = (Z[a] + Z[b]) * 0.5;
          const delta = (mx - X[i]) * this.rx[i] + (mz - Z[i]) * this.rz[i];
          const lim = Math.max(0, this.hw[i] - margin);
          o[i] = clamp(o[i] + delta * 0.6, -lim, lim);
        }
      }
    }
    // final smoothing
    const sm = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let j = -4; j <= 4; j++) sum += o[(i + j + n) % n];
      sm[i] = sum / 9;
    }
    this.line = sm;
    for (let i = 0; i < n; i++) {
      X[i] = this.px[i] + this.rx[i] * sm[i];
      Z[i] = this.pz[i] + this.rz[i] * sm[i];
    }
    // curvature of racing line (circumradius)
    const v = new Float32Array(n);
    const REF_LAT = 24;
    const K2 = 6;
    for (let i = 0; i < n; i++) {
      const a = (i - K2 + n) % n;
      const b = (i + K2) % n;
      const ax = X[a] - X[i];
      const az = Z[a] - Z[i];
      const bx = X[b] - X[i];
      const bz = Z[b] - Z[i];
      const cross = ax * bz - az * bx;
      const la = Math.hypot(ax, az);
      const lb = Math.hypot(bx, bz);
      const lc = Math.hypot(X[b] - X[a], Z[b] - Z[a]);
      const k = (2 * Math.abs(cross)) / Math.max(1e-3, la * lb * lc);
      // banking helps when it leans into the corner
      const turnSign = Math.sign(this.curv[i]);
      const bankHelp = turnSign * this.bank[i];
      const lat = REF_LAT * (1 + clamp(bankHelp, -0.2, 0.4) * 1.6);
      v[i] = Math.min(105, Math.sqrt(lat / Math.max(k, 1e-5)));
    }
    // braking pass (circular)
    const BRAKE = 15;
    for (let loop = 0; loop < 3; loop++) {
      for (let i = n - 1; i >= 0; i--) {
        const j = (i + 1) % n;
        const ds = SPACING;
        v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * BRAKE * ds));
      }
    }
    this.speedLimit = v;
  }

  /** Is this world point inside any track corridor (+margin)? Slow-ish; for scenery placement. */
  nearTrack(x: number, z: number, margin: number): boolean {
    for (let i = 0; i < this.n; i += 2) {
      const dx = this.px[i] - x;
      const dz = this.pz[i] - z;
      const lim = this.hw[i] + Math.max(this.vl[i], this.vr[i]) + margin;
      if (dx * dx + dz * dz < lim * lim) return true;
    }
    return false;
  }

  flagsAt(s: number): number {
    return this.flags[this.indexAt(s)];
  }

  isTunnel(i: number): boolean {
    return (this.flags[i] & FLAG_TUNNEL) !== 0;
  }
  isBridge(i: number): boolean {
    return (this.flags[i] & FLAG_BRIDGE) !== 0;
  }
  noKerb(i: number): boolean {
    return (this.flags[i] & FLAG_NOKERB) !== 0;
  }
  isPit(i: number): boolean {
    return (this.flags[i] & FLAG_PIT) !== 0;
  }
}
