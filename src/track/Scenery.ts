import * as THREE from 'three';
import { mulberry32 } from '../core/math';
import { lambert } from '../render/Materials';
import {
  adAtlasTexture,
  barkTexture,
  chevronTexture,
  crowdTexture,
  foliageTexture,
  glowTexture,
  palmLeafTexture,
  reflectorTexture,
  rockTexture,
} from '../render/Textures';
import { GeoBuilder } from './GeoBuilder';
import {
  bushProto,
  chevronSignProto,
  coneProto,
  delineatorProto,
  hutProto,
  lanternProto,
  lifeguardProto,
  parasolProto,
  palmProto,
  pineProto,
  rockProto,
  roundTreeProto,
  streetlightProto,
  vendingProto,
  type ProtoPart,
} from './Props';
import type { Terrain } from './Terrain';
import type { Track } from './Track';

export type Animator = (t: number, dt: number) => void;

/** Retro-reflective material: brighter the closer it is to the camera (headlights). */
export function reflectiveMaterial(map: THREE.Texture): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vRefl;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 rw = modelMatrix * vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          rw = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        #endif
        vRefl = 0.35 + 1.1 * (1.0 - smoothstep(25.0, 140.0, distance(rw.xyz, cameraPosition)));`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vRefl;')
      .replace('#include <opaque_fragment>', 'outgoingLight *= vRefl;\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'reflective';
  return m;
}

interface ProtoEntry {
  parts: ProtoPart[];
  mats: Matrix4List;
}
type Matrix4List = THREE.Matrix4[];

export class Scenery {
  readonly group = new THREE.Group();
  readonly animators: Animator[] = [];
  /** Night lamp head positions (for road lighting). */
  readonly lamps: THREE.Vector3[] = [];
  private glows: { p: THREE.Vector3; c: THREE.Color; s: number }[] = [];
  private protos = new Map<string, ProtoEntry>();
  private statics = new Map<string, { g: GeoBuilder; mat: () => THREE.Material; flat: boolean }>();
  private mats = new Map<string, THREE.Material>();
  readonly rnd: () => number;
  crowdTex: THREE.Texture | null = null;

  constructor(
    readonly track: Track,
    readonly terrain: Terrain,
    readonly night: boolean,
    seed = 1,
  ) {
    this.rnd = mulberry32(seed);
    this.group.name = 'scenery';
  }

  material(key: string): THREE.Material {
    let m = this.mats.get(key);
    if (m) return m;
    const night = this.night;
    switch (key) {
      case 'bark':
        m = lambert({ map: barkTexture() });
        break;
      case 'palm':
        m = lambert({ map: palmLeafTexture(), alphaTest: 0.5, side: THREE.DoubleSide, color: night ? 0x5a7a7a : 0xffffff });
        break;
      case 'trunk':
        m = lambert({ vertexColors: true });
        break;
      case 'foliage':
        m = lambert({ map: foliageTexture(night), vertexColors: true, side: THREE.DoubleSide });
        break;
      case 'rock':
        m = lambert({ map: rockTexture(night), vertexColors: true });
        break;
      case 'metal':
        m = lambert({ vertexColors: true });
        break;
      case 'lamp':
        m = new THREE.MeshBasicMaterial({ color: night ? 0xfff0c0 : 0xd8dce0 });
        break;
      case 'sign':
        m = reflectiveMaterial(chevronTexture());
        break;
      case 'reflector':
        m = reflectiveMaterial(reflectorTexture());
        break;
      case 'plain':
        m = lambert({ vertexColors: true });
        break;
      case 'vending':
        m = new THREE.MeshBasicMaterial({ color: 0xe8f6ff });
        break;
      case 'ads':
        m = lambert({ map: adAtlasTexture() });
        break;
      case 'adsLit':
        m = new THREE.MeshBasicMaterial({ map: adAtlasTexture() });
        break;
      case 'posts':
        m = lambert({ vertexColors: true, color: 0x9aa0aa });
        break;
      case 'crowd': {
        const t = crowdTexture().clone();
        t.needsUpdate = true;
        this.crowdTex = t;
        m = lambert({ map: t, vertexColors: true });
        break;
      }
      default:
        throw new Error('unknown material ' + key);
    }
    this.mats.set(key, m);
    return m;
  }

  private protoFor(name: string): ProtoEntry {
    let e = this.protos.get(name);
    if (e) return e;
    let parts: ProtoPart[];
    switch (name) {
      case 'palm0':
        parts = palmProto(0);
        break;
      case 'palm1':
        parts = palmProto(1);
        break;
      case 'palm2':
        parts = palmProto(2);
        break;
      case 'pine0':
        parts = pineProto(0, this.night);
        break;
      case 'pine1':
        parts = pineProto(1, this.night);
        break;
      case 'tree0':
        parts = roundTreeProto(0);
        break;
      case 'tree1':
        parts = roundTreeProto(1);
        break;
      case 'bush':
        parts = bushProto();
        break;
      case 'rock0':
        parts = rockProto(0);
        break;
      case 'rock1':
        parts = rockProto(1);
        break;
      case 'streetlight':
        parts = streetlightProto();
        break;
      case 'chevron':
        parts = chevronSignProto();
        break;
      case 'cone':
        parts = coneProto();
        break;
      case 'vending':
        parts = vendingProto();
        break;
      case 'parasol0':
      case 'parasol1':
      case 'parasol2':
        parts = parasolProto(Number(name.slice(-1)));
        break;
      case 'hut0':
      case 'hut1':
      case 'hut2':
      case 'hut3':
        parts = hutProto(Number(name.slice(-1)));
        break;
      case 'lifeguard':
        parts = lifeguardProto();
        break;
      case 'delineator':
        parts = delineatorProto();
        break;
      case 'lantern':
        parts = lanternProto();
        break;
      default:
        throw new Error('unknown proto ' + name);
    }
    e = { parts, mats: [] };
    this.protos.set(name, e);
    return e;
  }

  place(name: string, x: number, y: number, z: number, rotY = 0, scale = 1): void {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
      new THREE.Vector3(scale, scale, scale),
    );
    this.protoFor(name).mats.push(m);
  }

  /** Merged static geometry bucket. */
  stat(key: string, mat: () => THREE.Material, flat = false): GeoBuilder {
    let e = this.statics.get(key);
    if (!e) {
      e = { g: new GeoBuilder(), mat, flat };
      this.statics.set(key, e);
    }
    return e.g;
  }

  glow(p: THREE.Vector3, color: number, size: number): void {
    this.glows.push({ p: p.clone(), c: new THREE.Color(color), s: size });
  }

  // ------------------------------------------------------------ placement helpers
  private tmp = new THREE.Vector3();

  /** Position beyond the wall on a side (side -1 left, +1 right), off metres outward. */
  side(s: number, side: number, off: number): { x: number; y: number; z: number; rot: number; i: number } {
    const tr = this.track;
    const i = tr.indexAt(s);
    const v = side < 0 ? tr.vl[i] : tr.vr[i];
    const d = side * (tr.hw[i] + v + off);
    tr.pointAt(s, d, this.tmp);
    const rx = tr.rx[i];
    const rz = tr.rz[i];
    const rot = side < 0 ? Math.atan2(rx, rz) : Math.atan2(-rx, -rz);
    const y = off > 0 ? this.terrain.heightAt(this.tmp.x, this.tmp.z) : this.tmp.y;
    return { x: this.tmp.x, y, z: this.tmp.z, rot, i };
  }

  /** True if (x,z) is at least margin metres outside every road corridor. */
  clear(x: number, z: number, margin: number): boolean {
    const tr = this.track;
    // coarse check against all samples (every 3rd), fine enough for props
    for (let i = 0; i < tr.n; i += 3) {
      const dx = tr.px[i] - x;
      const dz = tr.pz[i] - z;
      const lim = tr.hw[i] + Math.max(tr.vl[i], tr.vr[i]) + margin;
      if (dx * dx + dz * dz < lim * lim) return false;
    }
    return true;
  }

  /** Scatter props in a band beyond the walls along [s0,s1). */
  scatter(names: string[], s0: number, s1: number, step: number, side: number, offMin: number, offMax: number, scaleMin = 0.8, scaleMax = 1.25, margin = 3): void {
    for (let s = s0; s < s1; s += step * (0.6 + this.rnd() * 0.8)) {
      const off = offMin + this.rnd() * (offMax - offMin);
      const p = this.side(s, side, off);
      if (!this.clear(p.x, p.z, margin)) continue;
      const name = names[(this.rnd() * names.length) | 0];
      const y = this.terrain.heightAt(p.x, p.z);
      this.place(name, p.x, y - 0.2, p.z, this.rnd() * Math.PI * 2, scaleMin + this.rnd() * (scaleMax - scaleMin));
    }
  }

  /** Random props in a rectangle (world), avoiding road corridors. */
  scatterArea(names: string[], x0: number, z0: number, x1: number, z1: number, count: number, margin = 6, minY = -Infinity, maxY = Infinity): void {
    for (let k = 0; k < count; k++) {
      const x = x0 + this.rnd() * (x1 - x0);
      const z = z0 + this.rnd() * (z1 - z0);
      if (!this.clear(x, z, margin)) continue;
      const y = this.terrain.heightAt(x, z);
      if (y < minY || y > maxY) continue;
      this.place(names[(this.rnd() * names.length) | 0], x, y - 0.2, z, this.rnd() * Math.PI * 2, 0.8 + this.rnd() * 0.6);
    }
  }

  finish(): void {
    for (const [, e] of this.protos) {
      if (e.mats.length === 0) continue;
      for (const part of e.parts) {
        const im = new THREE.InstancedMesh(part.geo, this.material(part.mat), e.mats.length);
        e.mats.forEach((m, k) => im.setMatrixAt(k, m));
        im.instanceMatrix.needsUpdate = true;
        im.computeBoundingSphere();
        this.group.add(im);
      }
    }
    for (const [key, e] of this.statics) {
      if (e.g.count === 0) continue;
      const mesh = new THREE.Mesh(e.g.build(e.flat), e.mat());
      mesh.name = key;
      this.group.add(mesh);
    }
    if (this.glows.length) {
      const pos = new Float32Array(this.glows.length * 3);
      const col = new Float32Array(this.glows.length * 3);
      const size = new Float32Array(this.glows.length);
      this.glows.forEach((g, k) => {
        pos.set([g.p.x, g.p.y, g.p.z], k * 3);
        col.set([g.c.r, g.c.g, g.c.b], k * 3);
        size[k] = g.s;
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
      const mat = new THREE.ShaderMaterial({
        uniforms: { map: { value: glowTexture() }, uScale: { value: 300 } },
        vertexShader: `
          attribute float size;
          varying vec3 vColor;
          uniform float uScale;
          void main() {
            vColor = color;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = clamp(size * uScale / -mv.z, 1.0, 96.0);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          uniform sampler2D map;
          varying vec3 vColor;
          void main() {
            vec4 t = texture2D(map, gl_PointCoord);
            gl_FragColor = vec4(vColor * t.a, 1.0);
          }`,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      pts.renderOrder = 5;
      this.group.add(pts);
    }
    if (this.crowdTex) {
      const t = this.crowdTex;
      let acc = 0;
      this.animators.push((_time, dt) => {
        acc += dt;
        t.offset.y = Math.floor(acc * 5) % 2 === 0 ? 0 : -0.5;
      });
    }
  }
}
