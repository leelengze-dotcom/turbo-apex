import * as THREE from 'three';
import { smokeTexture } from './Textures';

export type ParticleKind = 'smoke' | 'dust' | 'spark' | 'flame' | 'splash';

const MAX = 700;

/** Pooled billboard particles rendered as a single Points object. */
export class Particles {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 4);
  private size = new Float32Array(MAX);
  private vel = new Float32Array(MAX * 3);
  private life = new Float32Array(MAX);
  private maxLife = new Float32Array(MAX);
  private kind = new Uint8Array(MAX);
  private grow = new Float32Array(MAX);
  private next = 0;
  private geo: THREE.BufferGeometry;

  constructor(night = false) {
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('psize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: smokeTexture() }, uScale: { value: 300 }, uNight: { value: night ? 0.45 : 1 } },
      vertexShader: `
        attribute vec4 pcolor;
        attribute float psize;
        varying vec4 vC;
        uniform float uScale;
        void main() {
          vC = pcolor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = psize > 0.0 ? clamp(psize * uScale / -mv.z, 1.0, 160.0) : 0.0;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D map;
        uniform float uNight;
        varying vec4 vC;
        void main() {
          vec4 t = texture2D(map, gl_PointCoord);
          if (t.a * vC.a < 0.08) discard;
          float lit = vC.r > 0.99 && vC.b < 0.5 ? 1.0 : uNight;
          gl_FragColor = vec4(t.rgb * vC.rgb * lit, t.a * vC.a);
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
  }

  emit(kind: ParticleKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number): void {
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.size[i] = size;
    this.kind[i] = kind === 'smoke' ? 0 : kind === 'dust' ? 1 : kind === 'spark' ? 2 : kind === 'flame' ? 3 : 4;
    this.grow[i] = kind === 'smoke' ? 3.2 : kind === 'dust' ? 2.6 : kind === 'splash' ? 1.5 : 0;
  }

  update(dt: number): void {
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) {
        this.size[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const t = 1 - this.life[i] / this.maxLife[i];
      const k = this.kind[i];
      const drag = k === 2 ? 0.4 : 2.2;
      this.vel[i * 3] *= Math.exp(-drag * dt);
      this.vel[i * 3 + 2] *= Math.exp(-drag * dt);
      if (k === 2 || k === 4) this.vel[i * 3 + 1] -= 14 * dt;
      else this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * Math.exp(-1.5 * dt) + 0.6 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      const c = i * 4;
      switch (k) {
        case 0: // smoke
          this.col[c] = this.col[c + 1] = this.col[c + 2] = 0.95;
          this.col[c + 3] = (1 - t) * 0.75;
          break;
        case 1: // dust
          this.col[c] = 0.78;
          this.col[c + 1] = 0.66;
          this.col[c + 2] = 0.46;
          this.col[c + 3] = (1 - t) * 0.8;
          break;
        case 2: // spark
          this.col[c] = 1;
          this.col[c + 1] = 0.85 - t * 0.5;
          this.col[c + 2] = 0.3;
          this.col[c + 3] = 1 - t;
          break;
        case 3: // flame
          this.col[c] = 1;
          this.col[c + 1] = 0.75 - t * 0.5;
          this.col[c + 2] = 0.2;
          this.col[c + 3] = 1 - t;
          break;
        default: // splash
          this.col[c] = 0.85;
          this.col[c + 1] = 0.95;
          this.col[c + 2] = 1;
          this.col[c + 3] = (1 - t) * 0.8;
      }
    }
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('pcolor') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('psize') as THREE.BufferAttribute).needsUpdate = true;
  }

  clear(): void {
    this.life.fill(0);
    this.size.fill(0);
  }
}
