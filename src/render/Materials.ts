import * as THREE from 'three';

/**
 * Night lighting: streetlight pools and car headlight cones are evaluated
 * per-fragment on road/terrain materials from a small set of uniforms that
 * the race updates every frame (nearest lamps to the camera).
 */
export const MAX_LAMPS = 16;
export const MAX_HEADLIGHTS = 4;

export const nightUniforms = {
  uLampPos: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Vector3(0, -1000, 0)) },
  uLampCount: { value: 0 },
  uLampColor: { value: new THREE.Color(1.0, 0.78, 0.45) },
  uHeadPos: { value: Array.from({ length: MAX_HEADLIGHTS }, () => new THREE.Vector3(0, -1000, 0)) },
  uHeadDir: { value: Array.from({ length: MAX_HEADLIGHTS }, () => new THREE.Vector3(0, 0, 1)) },
  uHeadCount: { value: 0 },
  uNightAmount: { value: 0 },
};

const NIGHT_PARS = /* glsl */ `
uniform vec3 uLampPos[${MAX_LAMPS}];
uniform int uLampCount;
uniform vec3 uLampColor;
uniform vec3 uHeadPos[${MAX_HEADLIGHTS}];
uniform vec3 uHeadDir[${MAX_HEADLIGHTS}];
uniform int uHeadCount;
uniform float uNightAmount;
varying vec3 vNightWorld;
vec3 nightLight(vec3 wp) {
  vec3 acc = vec3(0.0);
  vec3 head = vec3(0.0);
  for (int i = 0; i < ${MAX_LAMPS}; i++) {
    if (i >= uLampCount) break;
    vec3 d = wp - uLampPos[i];
    float r2 = dot(d.xz, d.xz) + max(0.0, d.y) * max(0.0, d.y) * 4.0;
    float fall = 1.0 / (1.0 + r2 * 0.02);
    fall *= 1.0 - smoothstep(180.0, 420.0, r2);
    acc += uLampColor * fall * 1.5;
  }
  for (int i = 0; i < ${MAX_HEADLIGHTS}; i++) {
    if (i >= uHeadCount) break;
    vec3 d = wp - uHeadPos[i];
    vec2 dir = normalize(uHeadDir[i].xz);
    float along = dot(d.xz, dir);
    float lateral = abs(dir.x * d.z - dir.y * d.x);
    float width = 1.3 + along * 0.32;
    float cone = (1.0 - smoothstep(width * 0.55, width, lateral)) * step(0.5, along);
    // the pool starts a few metres ahead of the lamps, peaks, then fades with distance
    float atten = smoothstep(0.5, 7.0, along) * (1.0 - smoothstep(14.0, 75.0, along)) * cone;
    atten *= 1.0 - smoothstep(2.5, 6.0, abs(d.y));
    head += vec3(1.0, 0.96, 0.82) * atten * 1.1;
  }
  acc = min(acc, vec3(1.7)) + min(head, vec3(1.15));
  return floor(acc * 5.0 + 0.5) / 5.0 * uNightAmount;
}
`;

export function applyNightLights<T extends THREE.Material>(mat: T): T {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, nightUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vNightWorld;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvNightWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + NIGHT_PARS)
      .replace('#include <envmap_fragment>', 'outgoingLight += diffuseColor.rgb * nightLight(vNightWorld);\n#include <envmap_fragment>');
  };
  mat.customProgramCacheKey = () => 'nightlights';
  return mat;
}

/** Lambert material with nearest textures; optional night lighting. */
export function lambert(params: THREE.MeshLambertMaterialParameters, night = false): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial(params);
  if (night) applyNightLights(m);
  return m;
}

/** Simple low-res sky cube for car reflections (generated from the theme colours). */
export function makeEnvCube(top: number, horizon: number, ground: number): THREE.CubeTexture {
  const size = 16;
  const faces: HTMLCanvasElement[] = [];
  const ct = new THREE.Color(top);
  const ch = new THREE.Color(horizon);
  const cg = new THREE.Color(ground);
  const css = (c: THREE.Color) => `rgb(${(c.r * 255) | 0},${(c.g * 255) | 0},${(c.b * 255) | 0})`;
  for (let f = 0; f < 6; f++) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    if (f === 2) {
      ctx.fillStyle = css(ct);
      ctx.fillRect(0, 0, size, size);
    } else if (f === 3) {
      ctx.fillStyle = css(cg);
      ctx.fillRect(0, 0, size, size);
    } else {
      for (let y = 0; y < size; y++) {
        const t = y / (size - 1);
        const col = t < 0.5 ? ct.clone().lerp(ch, t * 2) : ch.clone().lerp(cg, (t - 0.5) * 2 > 0.15 ? 1 : 0);
        ctx.fillStyle = css(col);
        ctx.fillRect(0, y, size, 1);
      }
      // a few bright "cloud" pixels for sparkle
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillRect((f * 5) % size, 3, 4, 2);
      ctx.fillRect((f * 7 + 6) % size, 5, 3, 1);
    }
    faces.push(c);
  }
  const tex = new THREE.CubeTexture(faces);
  tex.needsUpdate = true;
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}
