import * as THREE from 'three';
import type { Settings } from '../core/Settings';

/**
 * Renders the 3D scene at a low arcade resolution (384 lines) into a render
 * target, then composites it with the HUD canvas through a CRT shader.
 */
export const LOW_H = 384;
export const BASE_W = 512;

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tScene;
uniform sampler2D tHud;
uniform vec2 uLow;
uniform vec2 uOut;
uniform float uCrt;
uniform float uCurve;
uniform float uTime;
uniform float uFade;
varying vec2 vUv;

vec2 warp(vec2 uv) {
  vec2 c = uv * 2.0 - 1.0;
  c *= vec2(1.0 + (c.y * c.y) * 0.03 * uCurve, 1.0 + (c.x * c.x) * 0.04 * uCurve);
  return c * 0.5 + 0.5;
}

vec3 sampleScene(vec2 uv) {
  vec2 p = uv * uLow;
  vec2 ip = floor(p);
  vec2 fp = fract(p);
  // sharp-bilinear horizontally, nearest vertically (scanline friendly)
  float tx = clamp((fp.x - 0.5) * 3.0 + 0.5, 0.0, 1.0);
  vec2 suv = vec2(ip.x + tx, ip.y + 0.5) / uLow;
  return texture2D(tScene, suv).rgb;
}

void main() {
  vec2 uv = uCrt > 0.5 ? warp(vUv) : vUv;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec3 col;
  vec2 pix = uv * uLow;
  vec2 hudUv = (floor(pix) + 0.5) / uLow;
  vec4 hud = texture2D(tHud, vec2(hudUv.x, 1.0 - hudUv.y));
  if (uCrt > 0.5) {
    col = sampleScene(uv);
    // cheap glow from neighbours
    vec2 o = 1.5 / uLow;
    vec3 glow = texture2D(tScene, uv + vec2(o.x, 0.0)).rgb + texture2D(tScene, uv - vec2(o.x, 0.0)).rgb
              + texture2D(tScene, uv + vec2(0.0, o.y)).rgb + texture2D(tScene, uv - vec2(0.0, o.y)).rgb;
    glow *= 0.25;
    col = mix(col, hud.rgb, hud.a);
    col += max(glow - 0.55, 0.0) * 0.45;
    // scanlines: fade strength when the output is too small to resolve them
    float ratio = uOut.y / uLow.y;
    float strength = smoothstep(1.6, 3.2, ratio) * 0.42;
    float d = fract(pix.y) - 0.5;
    float scan = 1.0 - strength * (1.0 - exp(-d * d * 10.0)) * 1.8;
    col *= max(scan, 0.35);
    // aperture grille
    float m = mod(gl_FragCoord.x, 3.0);
    vec3 mask = vec3(m < 1.0 ? 1.06 : 0.96, (m >= 1.0 && m < 2.0) ? 1.06 : 0.96, m >= 2.0 ? 1.06 : 0.96);
    col *= mix(vec3(1.0), mask, smoothstep(2.5, 4.0, ratio));
    col *= 1.0 + strength * 0.75;
    // saturation boost
    float l = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(vec3(l), col, 1.1);
    // vignette & rounded corners
    vec2 c = uv * 2.0 - 1.0;
    col *= 1.0 - 0.22 * dot(c * c, vec2(0.6, 0.8));
    vec2 cc = abs(c);
    float corner = smoothstep(1.0, 0.985, max(cc.x, cc.y) + 0.12 * pow(min(cc.x, cc.y) * max(cc.x, cc.y), 6.0));
    col *= corner;
    col *= 0.985 + 0.015 * sin(uTime * 120.0);
  } else {
    col = texture2D(tScene, (floor(pix) + 0.5) / uLow).rgb;
    col = mix(col, hud.rgb, hud.a);
  }
  col *= uFade;
  gl_FragColor = vec4(col, 1.0);
}`;

export class RetroRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  lowW = BASE_W;
  lowH = LOW_H;
  readonly rt: THREE.WebGLRenderTarget;
  readonly hudCanvas: HTMLCanvasElement;
  readonly hud: CanvasRenderingContext2D;
  private hudTex: THREE.CanvasTexture;
  private postScene = new THREE.Scene();
  private postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private postMat: THREE.ShaderMaterial;
  fade = 1;
  /** Called whenever the low-res size changes. */
  onResize: ((w: number, h: number) => void) | null = null;

  constructor(canvas: HTMLCanvasElement, private settings: Settings) {
    THREE.ColorManagement.enabled = false;
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
      preserveDrawingBuffer: true,
    });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.autoClear = true;
    this.rt = new THREE.WebGLRenderTarget(this.lowW, this.lowH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      generateMipmaps: false,
    });
    this.hudCanvas = document.createElement('canvas');
    this.hudCanvas.width = this.lowW;
    this.hudCanvas.height = this.lowH;
    this.hud = this.hudCanvas.getContext('2d')!;
    this.hud.imageSmoothingEnabled = false;
    this.hudTex = new THREE.CanvasTexture(this.hudCanvas);
    this.hudTex.minFilter = THREE.NearestFilter;
    this.hudTex.magFilter = THREE.NearestFilter;
    this.hudTex.generateMipmaps = false;
    this.hudTex.flipY = false;

    this.postMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        tScene: { value: this.rt.texture },
        tHud: { value: this.hudTex },
        uLow: { value: new THREE.Vector2(this.lowW, this.lowH) },
        uOut: { value: new THREE.Vector2(1, 1) },
        uCrt: { value: 1 },
        uCurve: { value: 1 },
        uTime: { value: 0 },
        uFade: { value: 1 },
      },
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat);
    quad.frustumCulled = false;
    this.postScene.add(quad);
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('fullscreenchange', () => setTimeout(() => this.resize(), 50));
    this.resize();
  }

  resize(): void {
    const ww = window.innerWidth;
    const wh = window.innerHeight;
    const wide = this.settings.aspect === 'wide';
    let cw: number;
    let ch: number;
    if (wide) {
      const aspect = Math.min(Math.max(ww / wh, 4 / 3), 2.4);
      ch = Math.min(wh, ww / aspect);
      cw = ch * aspect;
    } else {
      ch = Math.min(wh, (ww * 3) / 4);
      cw = (ch * 4) / 3;
    }
    cw = Math.floor(cw);
    ch = Math.floor(ch);
    this.canvas.style.width = `${cw}px`;
    this.canvas.style.height = `${ch}px`;
    this.canvas.style.left = `${Math.floor((ww - cw) / 2)}px`;
    this.canvas.style.top = `${Math.floor((wh - ch) / 2)}px`;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(cw, ch, false);
    const lw = wide ? Math.round((LOW_H * cw) / ch / 2) * 2 : BASE_W;
    if (lw !== this.lowW || this.hudCanvas.height !== LOW_H) {
      this.lowW = lw;
      this.rt.setSize(this.lowW, this.lowH);
      this.hudCanvas.width = this.lowW;
      this.hudCanvas.height = this.lowH;
      this.hud.imageSmoothingEnabled = false;
      this.hudTex.dispose();
      this.hudTex = new THREE.CanvasTexture(this.hudCanvas);
      this.hudTex.minFilter = THREE.NearestFilter;
      this.hudTex.magFilter = THREE.NearestFilter;
      this.hudTex.generateMipmaps = false;
      this.hudTex.flipY = false;
      this.postMat.uniforms.tHud.value = this.hudTex;
    }
    this.postMat.uniforms.uLow.value.set(this.lowW, this.lowH);
    this.postMat.uniforms.uOut.value.set(cw * dpr, ch * dpr);
    // side art visible only when there is room around a 4:3 screen
    const sideW = Math.floor((ww - cw) / 2);
    for (const id of ['sideLeft', 'sideRight']) {
      const el = document.getElementById(id);
      if (!el) continue;
      const show = sideW > 150;
      el.classList.toggle('visible', show);
      el.style.width = `${sideW}px`;
      if (id === 'sideLeft') el.style.left = '0px';
      else el.style.right = '0px';
    }
    this.onResize?.(this.lowW, this.lowH);
  }

  get aspect(): number {
    return this.lowW / this.lowH;
  }

  clearHud(): void {
    this.hud.setTransform(1, 0, 0, 1, 0, 0);
    this.hud.clearRect(0, 0, this.lowW, this.lowH);
  }

  /** Render a 3D scene into the low-res target (call multiple times for layers). */
  renderScene(scene: THREE.Scene, camera: THREE.Camera, clear = true): void {
    this.renderer.setRenderTarget(this.rt);
    if (clear) this.renderer.clear(true, true, true);
    else this.renderer.clearDepth();
    this.renderer.autoClear = false;
    this.renderer.render(scene, camera);
    this.renderer.autoClear = true;
  }

  clearScene(color = 0x000000): void {
    this.renderer.setRenderTarget(this.rt);
    this.renderer.setClearColor(color, 1);
    this.renderer.clear(true, true, true);
  }

  /** Composite low-res scene + HUD to the screen. */
  present(time: number): void {
    this.hudTex.needsUpdate = true;
    const u = this.postMat.uniforms;
    u.uCrt.value = this.settings.crt ? 1 : 0;
    u.uCurve.value = this.settings.curvature ? 1 : 0;
    u.uTime.value = time;
    u.uFade.value = this.fade;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCam);
  }
}
