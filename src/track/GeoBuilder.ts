import * as THREE from 'three';

/** Small helper to accumulate indexed triangle geometry. */
export class GeoBuilder {
  pos: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];

  get count(): number {
    return this.pos.length / 3;
  }

  v(x: number, y: number, z: number, u = 0, w = 0, c: number | [number, number, number] = 1): number {
    this.pos.push(x, y, z);
    this.uv.push(u, w);
    if (typeof c === 'number') this.col.push(c, c, c);
    else this.col.push(c[0], c[1], c[2]);
    return this.pos.length / 3 - 1;
  }

  tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  /** Quad a-b-c-d (counter-clockwise when viewed from the front). */
  quad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, b, c, a, c, d);
  }

  build(flat = false): THREE.BufferGeometry {
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    if (flat) g = g.toNonIndexed();
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }

  /** Axis-aligned box helper (in local coordinates, transformed by m). */
  box(m: THREE.Matrix4, sx: number, sy: number, sz: number, c: number | [number, number, number] = 1, uvScale = 1): void {
    const hx = sx / 2;
    const hy = sy / 2;
    const hz = sz / 2;
    const p = new THREE.Vector3();
    const faces: [number[], number[], number[], number[]][] = [
      // +x
      [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]],
      // -x
      [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]],
      // +y
      [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]],
      // -y
      [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]],
      // +z
      [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]],
      // -z
      [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]],
    ];
    for (const f of faces) {
      const ids = f.map((q, k) => {
        p.set(q[0], q[1], q[2]).applyMatrix4(m);
        const u = (k === 1 || k === 2 ? 1 : 0) * uvScale;
        const w = (k >= 2 ? 1 : 0) * uvScale;
        return this.v(p.x, p.y, p.z, u, w, c);
      });
      this.quad(ids[0], ids[1], ids[2], ids[3]);
    }
  }
}
