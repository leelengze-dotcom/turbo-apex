import * as THREE from 'three';
import { clamp, fbm, lerp, smoothstep } from '../core/math';
import { detailTexture } from '../render/Textures';
import type { Track } from './Track';
import type { TerrainSpec } from './TrackDef';

/**
 * Heightfield terrain around a track. Height = inverse-distance blend of the
 * road heights + a per-track shape function, carved flat under the road corridor.
 */
export class Terrain {
  nx = 0;
  nz = 0;
  x0 = 0;
  z0 = 0;
  cell = 8;
  heights!: Float32Array;
  /** Distance to the nearest road centre at each vertex. */
  dist!: Float32Array;
  mesh!: THREE.Mesh;

  constructor(
    private track: Track,
    private spec: TerrainSpec,
    material?: THREE.Material,
  ) {
    this.generate();
    this.buildMesh(material);
  }

  private generate(): void {
    const tr = this.track;
    const sp = this.spec;
    this.cell = sp.cell;
    this.x0 = Math.floor((tr.minX - sp.margin) / sp.cell) * sp.cell;
    this.z0 = Math.floor((tr.minZ - sp.margin) / sp.cell) * sp.cell;
    this.nx = Math.ceil((tr.maxX + sp.margin - this.x0) / sp.cell) + 1;
    this.nz = Math.ceil((tr.maxZ + sp.margin - this.z0) / sp.cell) + 1;
    const nx = this.nx;
    const nz = this.nz;
    this.heights = new Float32Array(nx * nz);
    this.dist = new Float32Array(nx * nz);
    sp.prepare?.(tr);

    // spatial hash of samples (every sample for nearest; every 5th for IDW)
    const B = 48;
    const buckets = new Map<number, number[]>();
    const key = (bx: number, bz: number) => (bx + 4096) * 8192 + (bz + 4096);
    for (let i = 0; i < tr.n; i++) {
      const bx = Math.floor(tr.px[i] / B);
      const bz = Math.floor(tr.pz[i] / B);
      const k = key(bx, bz);
      let arr = buckets.get(k);
      if (!arr) buckets.set(k, (arr = []));
      arr.push(i);
    }
    const R_IDW = 260;
    const rb = Math.ceil(R_IDW / B);
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const x = this.x0 + ix * sp.cell;
        const z = this.z0 + iz * sp.cell;
        const bx = Math.floor(x / B);
        const bz = Math.floor(z / B);
        let best = Infinity;
        let bi = -1;
        let bestAll = Infinity;
        let biAll = -1;
        let wsum = 0;
        let hsum = 0;
        for (let dz = -rb; dz <= rb; dz++)
          for (let dx = -rb; dx <= rb; dx++) {
            const arr = buckets.get(key(bx + dx, bz + dz));
            if (!arr) continue;
            for (let q = 0; q < arr.length; q++) {
              const i = arr[q];
              const ddx = tr.px[i] - x;
              const ddz = tr.pz[i] - z;
              const d2 = ddx * ddx + ddz * ddz;
              const bridge = tr.isBridge(i);
              if (d2 < best && !bridge) {
                best = d2;
                bi = i;
              }
              if (d2 < bestAll) {
                bestAll = d2;
                biAll = i;
              }
              if (i % 4 === 0 && d2 < R_IDW * R_IDW && !bridge) {
                const w = 1 / Math.pow(d2 + 900, 1.6);
                wsum += w;
                hsum += w * tr.py[i];
              }
            }
          }
        const idx = iz * nx + ix;
        const dist = Math.sqrt(best);
        this.dist[idx] = bi >= 0 ? dist : 1e5;
        const roadH = wsum > 0 ? hsum / wsum : sp.baseHeight;
        const far = smoothstep(R_IDW * 0.6, R_IDW, dist);
        const baseH = lerp(roadH, sp.baseHeight, bi >= 0 ? far : 1);
        // the shape sees the nearest sample including bridges (so water can sit under them)
        const si = biAll >= 0 ? biAll : bi;
        const lat0 = si >= 0 ? (x - tr.px[si]) * tr.rx[si] + (z - tr.pz[si]) * tr.rz[si] : 0;
        let h = baseH + sp.shape(x, z, bi >= 0 ? dist : 1e5, roadH, si, lat0);
        // noise grows with distance from the road
        h += (fbm(x * 0.012, z * 0.012, 3) - 0.5) * sp.noiseAmp * smoothstep(20, 120, dist);
        if (bi >= 0) {
          // carve the corridor: inside walls terrain sits under the road surface
          const i = bi;
          const side = (x - tr.px[i]) * tr.rx[i] + (z - tr.pz[i]) * tr.rz[i];
          const edge = tr.hw[i] + (side < 0 ? tr.vl[i] : tr.vr[i]) + 1.5;
          const lat = clamp(side, -edge, edge);
          const surf = tr.py[i] + lat * Math.tan(tr.bank[i]) - 1.0;
          const tw = smoothstep(edge, edge + sp.blend, dist);
          h = lerp(surf, h, tw);
        }
        this.heights[idx] = h;
      }
    }
  }

  heightAt(x: number, z: number): number {
    const fx = (x - this.x0) / this.cell;
    const fz = (z - this.z0) / this.cell;
    const ix = clamp(Math.floor(fx), 0, this.nx - 2);
    const iz = clamp(Math.floor(fz), 0, this.nz - 2);
    const tx = clamp(fx - ix, 0, 1);
    const tz = clamp(fz - iz, 0, 1);
    const h = this.heights;
    const nx = this.nx;
    const a = h[iz * nx + ix];
    const b = h[iz * nx + ix + 1];
    const c = h[(iz + 1) * nx + ix];
    const d = h[(iz + 1) * nx + ix + 1];
    // match the triangulation used by the mesh (split along a-d diagonal)
    if (tx + tz <= 1) return a + (b - a) * tx + (c - a) * tz;
    return d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
  }

  private buildMesh(material?: THREE.Material): void {
    const nx = this.nx;
    const nz = this.nz;
    const pos = new Float32Array(nx * nz * 3);
    const col = new Float32Array(nx * nz * 3);
    const uv = new Float32Array(nx * nz * 2);
    for (let iz = 0; iz < nz; iz++)
      for (let ix = 0; ix < nx; ix++) {
        const i = iz * nx + ix;
        const x = this.x0 + ix * this.cell;
        const z = this.z0 + iz * this.cell;
        const h = this.heights[i];
        pos[i * 3] = x;
        pos[i * 3 + 1] = h;
        pos[i * 3 + 2] = z;
        uv[i * 2] = x / 24;
        uv[i * 2 + 1] = z / 24;
        const hx = this.heights[iz * nx + Math.min(nx - 1, ix + 1)] - this.heights[iz * nx + Math.max(0, ix - 1)];
        const hz = this.heights[Math.min(nz - 1, iz + 1) * nx + ix] - this.heights[Math.max(0, iz - 1) * nx + ix];
        const slope = Math.hypot(hx, hz) / (2 * this.cell);
        const c = this.spec.color(h, slope, x, z, this.dist[i]);
        col[i * 3] = c[0];
        col[i * 3 + 1] = c[1];
        col[i * 3 + 2] = c[2];
      }
    const idx: number[] = [];
    for (let iz = 0; iz < nz - 1; iz++)
      for (let ix = 0; ix < nx - 1; ix++) {
        const a = iz * nx + ix;
        const b = a + 1;
        const c = a + nx;
        const d = c + 1;
        // a-b-c and b-d-c  (diagonal b-c) -> consistent with heightAt split (tx+tz<=1)
        idx.push(a, c, b, b, c, d);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mat =
      material ??
      new THREE.MeshLambertMaterial({
        map: detailTexture(),
        vertexColors: true,
      });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.name = 'terrain';
  }
}
