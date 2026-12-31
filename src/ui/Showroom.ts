import * as THREE from 'three';
import { makeEnvCube } from '../render/Materials';
import { canvasTexture } from '../render/Textures';
import { CarModel } from '../vehicles/CarModel';
import type { CarSpec, Paint } from '../vehicles/CarSpecs';

/** A neon-lit turntable stage for presenting cars. */
export class Showroom {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private table: THREE.Group;
  private model: CarModel | null = null;
  private envMap: THREE.CubeTexture;
  private key = '';
  private spin = 0;
  private ring: THREE.Mesh;
  private beams: THREE.Mesh[] = [];
  private time = 0;
  /** extra yaw speed (spins fast when switching cars). */
  private boost = 0;
  orbit = true;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(34, aspect, 0.5, 200);
    this.scene.background = new THREE.Color(0x10062a);
    this.scene.fog = new THREE.Fog(0x10062a, 18, 60);
    this.envMap = makeEnvCube(0x3a2a8a, 0xffd0f0, 0x101018);
    const sun = new THREE.DirectionalLight(0xffffff, 2.6);
    sun.position.set(-4, 9, 6);
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight(0x60c0ff, 1.6);
    rim.position.set(5, 3, -7);
    this.scene.add(rim);
    this.scene.add(new THREE.HemisphereLight(0xb0a0ff, 0x302040, 1.5));
    // floor grid
    const gridTex = canvasTexture(
      64,
      64,
      (ctx) => {
        ctx.fillStyle = '#1a0c3a';
        ctx.fillRect(0, 0, 64, 64);
        ctx.fillStyle = '#ff40c0';
        ctx.fillRect(0, 0, 64, 2);
        ctx.fillRect(0, 0, 2, 64);
      },
      { repeat: true },
    );
    gridTex.repeat.set(30, 30);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshBasicMaterial({ map: gridTex }));
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);
    // turntable
    this.table = new THREE.Group();
    const discTex = canvasTexture(128, 128, (ctx) => {
      ctx.fillStyle = '#1a1a26';
      ctx.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 24; i++) {
        ctx.fillStyle = i % 2 ? '#2a2a3a' : '#22222f';
        ctx.beginPath();
        ctx.moveTo(64, 64);
        ctx.arc(64, 64, 64, (i / 24) * Math.PI * 2, ((i + 1) / 24) * Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = '#ffd21f';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(64, 64, 60, 0, Math.PI * 2);
      ctx.stroke();
    });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.7, 0.25, 32), [
      new THREE.MeshLambertMaterial({ color: 0x8a8aa0 }),
      new THREE.MeshLambertMaterial({ map: discTex }),
      new THREE.MeshLambertMaterial({ color: 0x202030 }),
    ]);
    disc.position.y = 0.125;
    this.table.add(disc);
    this.scene.add(this.table);
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(3.85, 0.07, 4, 48), new THREE.MeshBasicMaterial({ color: 0x40e0ff }));
    this.ring.rotation.x = Math.PI / 2;
    this.ring.position.y = 0.2;
    this.scene.add(this.ring);
    // light beams
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    for (let i = 0; i < 4; i++) {
      const b = new THREE.Mesh(new THREE.ConeGeometry(1.8, 14, 12, 1, true), beamMat.clone());
      const a = (i / 4) * Math.PI * 2 + 0.4;
      b.position.set(Math.cos(a) * 6, 7, Math.sin(a) * 6 - 2);
      b.lookAt(0, 0, 0);
      b.rotateX(-Math.PI / 2);
      this.beams.push(b);
      this.scene.add(b);
    }
    this.camera.position.set(0, 2.4, 9.5);
    this.camera.lookAt(0, 0.7, 0);
  }

  setAspect(a: number): void {
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
  }

  show(spec: CarSpec, paint: Paint, num = 7, whoosh = true): void {
    const key = spec.id;
    if (this.model && this.key === key) {
      this.model.setPaint(paint);
      return;
    }
    if (this.model) {
      this.table.remove(this.model.root);
      this.model.dispose();
    }
    this.model = new CarModel(spec, paint, num, this.envMap, false);
    this.model.root.position.y = 0.25;
    this.table.add(this.model.root);
    this.key = key;
    if (whoosh) this.boost = 9;
  }

  update(dt: number): void {
    this.time += dt;
    this.boost *= Math.exp(-dt * 4);
    this.spin += dt * (0.55 + this.boost);
    this.table.rotation.y = this.spin;
    (this.ring.material as THREE.MeshBasicMaterial).color.setHSL((this.time * 0.1) % 1, 0.9, 0.6);
    this.beams.forEach((b, i) => {
      (b.material as THREE.MeshBasicMaterial).color.setHSL((this.time * 0.07 + i * 0.25) % 1, 0.8, 0.6);
    });
    if (this.orbit) {
      const a = Math.sin(this.time * 0.25) * 0.25;
      this.camera.position.set(Math.sin(a) * 9.5, 2.3 + Math.sin(this.time * 0.4) * 0.2, Math.cos(a) * 9.5);
      this.camera.lookAt(0, 0.75, 0);
    }
    if (this.model) this.model.animateWheels(0, Math.sin(this.time * 0.8) * 0.3);
  }

  /** Frame the car to one side of the screen (offset in NDC units). */
  frame(offsetX: number, dist = 9.5, height = 2.3): void {
    this.orbit = false;
    this.camera.position.set(0, height, dist);
    this.camera.lookAt(0, 0.75, 0);
    this.camera.setViewOffset(1000, 1000, -offsetX * 500, 0, 1000, 1000);
  }

  /** Free orbit; offsetY (fraction of the screen height) moves the car down to leave room for a title. */
  unframe(offsetY = 0): void {
    this.orbit = true;
    if (offsetY) this.camera.setViewOffset(1000, 1000, 0, -offsetY * 1000, 1000, 1000);
    else this.camera.clearViewOffset();
  }

  dispose(): void {
    if (this.model) this.model.dispose();
    this.model = null;
    this.key = '';
  }
}
