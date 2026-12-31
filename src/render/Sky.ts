import * as THREE from 'three';
import { mulberry32 } from '../core/math';
import type { TrackTheme } from '../track/TrackDef';
import { canvasTexture, cloudTexture, glowTexture, skylineTexture } from './Textures';

const R = 900;

/** Sky dome and far scenery. The group follows the camera position (infinitely far). */
export class Sky {
  readonly group = new THREE.Group();
  readonly sunDir = new THREE.Vector3();
  private clouds: THREE.Mesh[] = [];
  private stars: THREE.Points | null = null;

  constructor(private theme: TrackTheme) {
    this.group.name = 'sky';
    this.group.renderOrder = -10;
    this.sunDir.set(...theme.sunDir).normalize();
    this.buildDome();
    if (theme.clouds > 0) this.buildClouds(theme.clouds);
    if (theme.sunVisible) this.buildSun();
    if (theme.stars) this.buildStars();
  }

  private basic(params: THREE.MeshBasicMaterialParameters): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({ fog: false, depthWrite: false, ...params });
  }

  private buildDome(): void {
    const g = new THREE.SphereGeometry(R, 24, 24);
    const top = new THREE.Color(this.theme.skyTop);
    const hor = new THREE.Color(this.theme.skyHorizon);
    const gnd = new THREE.Color(this.theme.skyGround);
    const pos = g.getAttribute('position');
    const cols = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / R;
      if (y >= 0) {
        // banded gradient
        const t = Math.pow(Math.min(1, y * 1.6), 0.7);
        const q = Math.round(t * 7) / 7;
        c.copy(hor).lerp(top, q);
      } else {
        c.copy(hor).lerp(gnd, Math.min(1, -y * 8));
      }
      cols[i * 3] = c.r;
      cols[i * 3 + 1] = c.g;
      cols[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const dome = new THREE.Mesh(g, this.basic({ vertexColors: true, side: THREE.BackSide }));
    dome.renderOrder = -10;
    this.group.add(dome);
  }

  private buildClouds(count: number): void {
    const rnd = mulberry32(77);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rnd() * 0.3;
      const el = (2 + rnd() * 16) * (Math.PI / 180);
      const dist = R * 0.82;
      const w = 180 + rnd() * 220;
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(w, w / 2),
        this.basic({ map: cloudTexture(i % 5), transparent: true, alphaTest: 0.5 }),
      );
      mesh.position.set(Math.cos(a) * Math.cos(el) * dist, Math.sin(el) * dist + w * 0.12, Math.sin(a) * Math.cos(el) * dist);
      mesh.lookAt(0, mesh.position.y * 0.9, 0);
      mesh.renderOrder = -8;
      this.clouds.push(mesh);
      this.group.add(mesh);
    }
  }

  private buildSun(): void {
    const d = this.sunDir.clone().multiplyScalar(R * 0.8);
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(260, 260),
      this.basic({ map: glowTexture(), color: 0xfff2b0, transparent: true, blending: THREE.AdditiveBlending, opacity: 0.85 }),
    );
    glow.position.copy(d);
    glow.lookAt(0, 0, 0);
    glow.renderOrder = -9;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(24, 10), this.basic({ color: 0xfffbe8 }));
    disc.position.copy(d).multiplyScalar(0.99);
    disc.lookAt(0, 0, 0);
    disc.renderOrder = -9;
    this.group.add(glow, disc);
  }

  private buildStars(): void {
    const rnd = mulberry32(3);
    const N = 700;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const a = rnd() * Math.PI * 2;
      const y = 0.08 + Math.pow(rnd(), 0.8) * 0.92;
      const r = Math.sqrt(1 - y * y);
      pos[i * 3] = Math.cos(a) * r * R * 0.9;
      pos[i * 3 + 1] = y * R * 0.9;
      pos[i * 3 + 2] = Math.sin(a) * r * R * 0.9;
      const b = 0.45 + rnd() * 0.55;
      const tint = rnd();
      col[i * 3] = b * (tint < 0.2 ? 1 : 0.85);
      col[i * 3 + 1] = b * 0.9;
      col[i * 3 + 2] = b * (tint > 0.8 ? 1 : 0.95);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false }));
    this.stars.renderOrder = -9;
    this.group.add(this.stars);
    // moon
    const moonTex = canvasTexture(
      32,
      32,
      (ctx) => {
        ctx.clearRect(0, 0, 32, 32);
        ctx.fillStyle = '#f4f0d8';
        ctx.beginPath();
        ctx.arc(16, 16, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#d4ceb0';
        for (const [x, y, r] of [
          [11, 12, 3],
          [20, 19, 4],
          [18, 9, 2],
          [10, 21, 2],
        ])
          ctx.fillRect(x - r / 2, y - r / 2, r, r);
      },
      { repeat: false, mip: false },
    );
    const md = this.sunDir.clone().multiplyScalar(R * 0.8);
    const moon = new THREE.Mesh(new THREE.PlaneGeometry(50, 50), this.basic({ map: moonTex, transparent: true, alphaTest: 0.4 }));
    moon.position.copy(md);
    moon.lookAt(0, 0, 0);
    const halo = new THREE.Mesh(
      new THREE.PlaneGeometry(220, 220),
      this.basic({ map: glowTexture(), color: 0x6a7ab8, transparent: true, blending: THREE.AdditiveBlending, opacity: 0.5 }),
    );
    halo.position.copy(md).multiplyScalar(1.01);
    halo.lookAt(0, 0, 0);
    this.group.add(halo, moon);
  }

  /** Jagged mountain silhouette ring segment between angles (radians). */
  addMountains(from: number, to: number, minH: number, maxH: number, color: number, seed: number, radius = R * 0.7, topColor?: number): void {
    const rnd = mulberry32(seed);
    const steps = Math.max(6, Math.round(((to - from) / (Math.PI * 2)) * 64));
    const pos: number[] = [];
    const col: number[] = [];
    const base = new THREE.Color(color);
    const topC = new THREE.Color(topColor ?? color);
    let prevH = minH + rnd() * (maxH - minH);
    for (let i = 0; i < steps; i++) {
      const a0 = from + ((to - from) * i) / steps;
      const a1 = from + ((to - from) * (i + 1)) / steps;
      const h0 = prevH;
      const h1 = minH + rnd() * (maxH - minH);
      prevH = h1;
      const x0 = Math.cos(a0) * radius;
      const z0 = Math.sin(a0) * radius;
      const x1 = Math.cos(a1) * radius;
      const z1 = Math.sin(a1) * radius;
      const yb = -40;
      // two triangles per step
      pos.push(x0, yb, z0, x1, yb, z1, x1, h1, z1);
      pos.push(x0, yb, z0, x1, h1, z1, x0, h0, z0);
      for (const y of [yb, yb, h1, yb, h1, h0]) {
        const c = base.clone().lerp(topC, Math.max(0, y / maxH));
        col.push(c.r, c.g, c.b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = new THREE.Mesh(g, this.basic({ vertexColors: true, side: THREE.DoubleSide }));
    m.renderOrder = -7;
    this.group.add(m);
  }

  /** Night city skyline band between angles. */
  addSkyline(from: number, to: number, height: number, radius = R * 0.66, yBase = -10): void {
    const steps = 24;
    const pos: number[] = [];
    const uv: number[] = [];
    const arcLen = (to - from) * radius;
    const reps = Math.max(1, Math.round(arcLen / (height * 5.3)));
    for (let i = 0; i < steps; i++) {
      const a0 = from + ((to - from) * i) / steps;
      const a1 = from + ((to - from) * (i + 1)) / steps;
      const u0 = (i / steps) * reps;
      const u1 = ((i + 1) / steps) * reps;
      const x0 = Math.cos(a0) * radius;
      const z0 = Math.sin(a0) * radius;
      const x1 = Math.cos(a1) * radius;
      const z1 = Math.sin(a1) * radius;
      pos.push(x0, yBase, z0, x1, yBase, z1, x1, yBase + height, z1);
      uv.push(u0, 0, u1, 0, u1, 1);
      pos.push(x0, yBase, z0, x1, yBase + height, z1, x0, yBase + height, z0);
      uv.push(u0, 0, u1, 1, u0, 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const m = new THREE.Mesh(g, this.basic({ map: skylineTexture(), transparent: true, alphaTest: 0.3, side: THREE.DoubleSide }));
    m.renderOrder = -6;
    this.group.add(m);
  }

  update(camera: THREE.Camera, time: number): void {
    this.group.position.copy(camera.position);
    for (let i = 0; i < this.clouds.length; i++) {
      // slow drift around the sky
      const c = this.clouds[i];
      const a = 0.0025 * time + i;
      c.position.y += Math.sin(a) * 0.002;
    }
    if (this.stars) this.stars.rotation.y = time * 0.002;
  }
}
