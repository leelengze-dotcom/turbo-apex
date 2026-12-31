import * as THREE from 'three';
import { applyNightLights, makeEnvCube, MAX_HEADLIGHTS, MAX_LAMPS, nightUniforms } from '../render/Materials';
import { PAL } from '../render/PixelFont';
import { Sky } from '../render/Sky';
import { detailTexture, waterTexture } from '../render/Textures';
import { startGantry, type StartLights } from './decor';
import { Scenery } from './Scenery';
import { Terrain } from './Terrain';
import { Track } from './Track';
import { buildTrackMeshes } from './TrackBuilder';
import type { TrackDef } from './TrackDef';

/** Everything static about a race venue: track data + the 3D scene. */
export class World {
  readonly scene = new THREE.Scene();
  readonly track: Track;
  readonly terrain: Terrain;
  readonly sky: Sky;
  readonly scenery: Scenery;
  readonly envMap: THREE.CubeTexture;
  readonly startLights: StartLights;
  readonly night: boolean;
  private water: THREE.Mesh | null = null;
  private waterTex: THREE.Texture | null = null;
  private time = 0;
  private lampOrder: number[] = [];

  constructor(readonly def: TrackDef) {
    const th = def.theme;
    this.night = th.night;
    this.track = new Track(def);
    this.scene.background = new THREE.Color(th.fog);
    this.scene.fog = new THREE.Fog(th.fog, th.fogNear, th.fogFar);
    const sun = new THREE.DirectionalLight(th.sun, th.sunIntensity);
    sun.position.set(...th.sunDir);
    const hemi = new THREE.HemisphereLight(th.hemiSky, th.hemiGround, th.hemiIntensity);
    this.scene.add(sun, sun.target, hemi);
    this.envMap = makeEnvCube(th.skyTop, th.skyHorizon, th.night ? 0x101018 : 0x5a6a4a);

    const terrainMat = new THREE.MeshLambertMaterial({ map: detailTexture(), vertexColors: true });
    if (th.night) applyNightLights(terrainMat);
    this.terrain = new Terrain(this.track, def.terrain, terrainMat);
    this.scene.add(this.terrain.mesh);
    this.scene.add(buildTrackMeshes(this.track));
    this.sky = new Sky(th);
    this.scene.add(this.sky.group);
    if (def.id === 'emerald') this.addWater(false);

    this.scenery = new Scenery(this.track, this.terrain, th.night, def.id.length * 977);
    def.decorate({ track: this.track, terrain: this.terrain, group: this.scenery.group, scenery: this.scenery, sky: this.sky, night: th.night });
    this.startLights = startGantry(this.scenery, "TURBO APEX '98", '#2a0a55', PAL.fire);
    this.scenery.finish();
    this.scene.add(this.scenery.group);
    nightUniforms.uNightAmount.value = th.night ? 1 : 0;
  }

  private addWater(night: boolean): void {
    const tex = waterTexture(night).clone();
    tex.needsUpdate = true;
    tex.repeat.set(220, 220);
    this.waterTex = tex;
    const mat = new THREE.MeshLambertMaterial({ map: tex, color: 0xffffff });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), mat);
    water.rotation.x = -Math.PI / 2;
    const cx = (this.track.minX + this.track.maxX) / 2;
    const cz = (this.track.minZ + this.track.maxZ) / 2;
    water.position.set(cx, 0, cz);
    this.water = water;
    this.scene.add(water);
  }

  /** Per-frame animation; camera used for sky + nearest lamp selection. */
  update(camera: THREE.Camera, dt: number, headlights: { x: number; y: number; z: number; h: number }[] = []): void {
    this.time += dt;
    this.sky.update(camera, this.time);
    for (const a of this.scenery.animators) a(this.time, dt);
    if (this.waterTex) {
      this.waterTex.offset.x = this.time * 0.01;
      this.waterTex.offset.y = Math.sin(this.time * 0.3) * 0.02;
    }
    if (this.night) {
      const lamps = this.scenery.lamps;
      const cp = camera.position;
      if (this.lampOrder.length !== lamps.length) this.lampOrder = lamps.map((_, i) => i);
      this.lampOrder.sort((a, b) => lamps[a].distanceToSquared(cp) - lamps[b].distanceToSquared(cp));
      const n = Math.min(MAX_LAMPS, lamps.length);
      for (let i = 0; i < n; i++) nightUniforms.uLampPos.value[i].copy(lamps[this.lampOrder[i]]);
      nightUniforms.uLampCount.value = n;
      const hn = Math.min(MAX_HEADLIGHTS, headlights.length);
      for (let i = 0; i < hn; i++) {
        const hl = headlights[i];
        nightUniforms.uHeadPos.value[i].set(hl.x, hl.y, hl.z);
        nightUniforms.uHeadDir.value[i].set(Math.sin(hl.h), 0, Math.cos(hl.h));
      }
      nightUniforms.uHeadCount.value = hn;
    }
    nightUniforms.uNightAmount.value = this.night ? 1 : 0;
  }

  setStartLights(state: number): void {
    // state: 0 = off, 1..3 = that many red, 4 = all green
    this.startLights.lamps.forEach((m, k) => {
      if (state === 4) m.color.setHex(0x30ff50);
      else m.color.setHex(k < state ? 0xff2020 : 0x301010);
    });
  }

  dispose(): void {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }
}
