import * as THREE from 'three';

const MAX_QUADS = 1600;

/** Ring buffer of dark quads laid on the road behind sliding wheels. */
export class SkidMarks {
  readonly mesh: THREE.Mesh;
  private pos = new Float32Array(MAX_QUADS * 4 * 3);
  private alpha = new Float32Array(MAX_QUADS * 4);
  private next = 0;
  private geo: THREE.BufferGeometry;

  constructor() {
    this.geo = new THREE.BufferGeometry();
    const idx = new Uint32Array(MAX_QUADS * 6);
    for (let q = 0; q < MAX_QUADS; q++) {
      const b = q * 4;
      idx.set([b, b + 1, b + 2, b, b + 2, b + 3], q * 6);
    }
    this.geo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('skidAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      vertexShader: `
        attribute float skidAlpha;
        varying float vA;
        #include <fog_pars_vertex>
        void main() {
          vA = skidAlpha;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        varying float vA;
        #include <fog_pars_fragment>
        void main() {
          gl_FragColor = vec4(0.05, 0.05, 0.06, vA);
          #include <fog_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      fog: true,
      uniforms: THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  /** Add a quad from previous wheel position (ax,ay,az) to the new one, width w. */
  add(ax: number, ay: number, az: number, bx: number, by: number, bz: number, w: number, a: number): void {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.05 || len > 6) return;
    const px = (-dz / len) * w * 0.5;
    const pz = (dx / len) * w * 0.5;
    const q = this.next;
    this.next = (this.next + 1) % MAX_QUADS;
    const o = q * 12;
    const y0 = ay + 0.025;
    const y1 = by + 0.025;
    this.pos.set([ax - px, y0, az - pz, ax + px, y0, az + pz, bx + px, y1, bz + pz, bx - px, y1, bz - pz], o);
    this.alpha.set([a, a, a, a], q * 4);
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('skidAlpha') as THREE.BufferAttribute).needsUpdate = true;
  }

  clear(): void {
    this.alpha.fill(0);
    (this.geo.getAttribute('skidAlpha') as THREE.BufferAttribute).needsUpdate = true;
  }
}
