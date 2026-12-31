import * as THREE from 'three';
import { mulberry32 } from '../core/math';
import { drawText, PAL } from './PixelFont';

/** Procedural low-res textures. Everything is generated on canvases at startup. */

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

interface TexOpts {
  repeat?: boolean;
  mip?: boolean;
}

const cache = new Map<string, THREE.Texture>();

export function canvasTexture(w: number, h: number, draw: Draw, opts: TexOpts = {}): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  const mip = opts.mip ?? true;
  t.generateMipmaps = mip;
  t.minFilter = mip ? THREE.NearestMipmapLinearFilter : THREE.NearestFilter;
  if (opts.repeat ?? true) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

function cached(key: string, make: () => THREE.Texture): THREE.Texture {
  let t = cache.get(key);
  if (!t) {
    t = make();
    cache.set(key, t);
  }
  return t;
}

function rgb(r: number, g: number, b: number): string {
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

/** Per-pixel noisy fill. */
function noisy(ctx: CanvasRenderingContext2D, w: number, h: number, base: [number, number, number], vary: number, seed: number, x0 = 0, y0 = 0): void {
  const r = mulberry32(seed);
  const img = ctx.getImageData(x0, y0, w, h);
  for (let i = 0; i < w * h; i++) {
    const n = (r() - 0.5) * vary;
    img.data[i * 4] = Math.max(0, Math.min(255, base[0] + n));
    img.data[i * 4 + 1] = Math.max(0, Math.min(255, base[1] + n));
    img.data[i * 4 + 2] = Math.max(0, Math.min(255, base[2] + n));
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, x0, y0);
}

export type RoadStyle = 'speedway' | 'coast' | 'mountain';

/** Road surface: u across width (0..1), v along track. */
export function roadTexture(style: RoadStyle): THREE.Texture {
  return cached('road_' + style, () =>
    canvasTexture(64, 128, (ctx, w, h) => {
      const base: [number, number, number] =
        style === 'mountain' ? [58, 60, 70] : style === 'coast' ? [92, 92, 100] : [96, 96, 104];
      noisy(ctx, w, h, base, 26, 11);
      const r = mulberry32(7);
      // tar patches
      for (let i = 0; i < 18; i++) {
        ctx.fillStyle = `rgba(20,20,30,${0.08 + r() * 0.1})`;
        ctx.fillRect((r() * w) | 0, (r() * h) | 0, 2 + ((r() * 6) | 0), 2 + ((r() * 10) | 0));
      }
      // racing groove (darker band) for speedway
      if (style === 'speedway') {
        ctx.fillStyle = 'rgba(30,30,40,0.18)';
        ctx.fillRect(18, 0, 14, h);
      }
      const line = style === 'mountain' ? '#e8e8f0' : '#f4f4f4';
      // edge lines
      ctx.fillStyle = line;
      ctx.fillRect(2, 0, 2, h);
      ctx.fillRect(w - 4, 0, 2, h);
      if (style === 'speedway') {
        // three lanes, dashed
        for (const x of [21, 42]) for (let y = 0; y < h; y += 32) ctx.fillRect(x, y, 1, 16);
      } else if (style === 'coast') {
        // yellow double centre line
        ctx.fillStyle = '#ffcf2a';
        ctx.fillRect(30, 0, 1, h);
        ctx.fillRect(33, 0, 1, h);
      } else {
        ctx.fillStyle = '#f0f0f0';
        for (let y = 0; y < h; y += 32) ctx.fillRect(31, y, 2, 14);
      }
    }),
  );
}

export function kerbTexture(): THREE.Texture {
  return cached('kerb', () =>
    canvasTexture(8, 16, (ctx) => {
      ctx.fillStyle = '#e8202a';
      ctx.fillRect(0, 0, 8, 8);
      ctx.fillStyle = '#f8f8f8';
      ctx.fillRect(0, 8, 8, 8);
      ctx.fillStyle = 'rgba(0,0,0,0.15)';
      ctx.fillRect(0, 0, 1, 16);
    }),
  );
}

export function grassTexture(kind: 'stripe' | 'plain' | 'night' = 'plain'): THREE.Texture {
  return cached('grass_' + kind, () =>
    canvasTexture(64, 64, (ctx, w, h) => {
      const base: [number, number, number] = kind === 'night' ? [30, 58, 40] : [70, 168, 56];
      noisy(ctx, w, h, base, kind === 'night' ? 16 : 34, 21);
      if (kind === 'stripe') {
        ctx.fillStyle = 'rgba(255,255,160,0.10)';
        ctx.fillRect(0, 0, w, h / 2);
      }
      const r = mulberry32(5);
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = kind === 'night' ? 'rgba(10,30,20,0.5)' : 'rgba(30,110,30,0.6)';
        ctx.fillRect((r() * w) | 0, (r() * h) | 0, 1, 2);
      }
      if (kind !== 'night')
        for (let i = 0; i < 6; i++) {
          ctx.fillStyle = r() < 0.5 ? '#fff36b' : '#ffffff';
          ctx.fillRect((r() * w) | 0, (r() * h) | 0, 1, 1);
        }
    }),
  );
}

export function pavementTexture(): THREE.Texture {
  return cached('pavement', () =>
    canvasTexture(32, 32, (ctx, w, h) => {
      noisy(ctx, w, h, [178, 172, 168], 16, 41);
      ctx.fillStyle = 'rgba(60,50,50,0.45)';
      for (let k = 0; k < 4; k++) {
        ctx.fillRect(0, k * 8, w, 1);
        ctx.fillRect(((k % 2) * 8 + 4) % w, k * 8, 1, 8);
        ctx.fillRect(((k % 2) * 8 + 20) % w, k * 8, 1, 8);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      for (let k = 0; k < 4; k++) ctx.fillRect(0, k * 8 + 1, w, 1);
    }),
  );
}

export function sandTexture(): THREE.Texture {
  return cached('sand', () =>
    canvasTexture(64, 64, (ctx, w, h) => {
      noisy(ctx, w, h, [236, 214, 150], 30, 31);
      const r = mulberry32(9);
      for (let i = 0; i < 30; i++) {
        ctx.fillStyle = 'rgba(180,140,90,0.5)';
        ctx.fillRect((r() * w) | 0, (r() * h) | 0, 2, 1);
      }
    }),
  );
}

export function gravelTexture(): THREE.Texture {
  return cached('gravel', () =>
    canvasTexture(32, 32, (ctx, w, h) => {
      noisy(ctx, w, h, [168, 150, 120], 60, 41);
    }),
  );
}

export function rockTexture(night = false): THREE.Texture {
  return cached('rock' + night, () =>
    canvasTexture(64, 64, (ctx, w, h) => {
      const base: [number, number, number] = night ? [70, 66, 82] : [150, 128, 104];
      noisy(ctx, w, h, base, 30, 51);
      const r = mulberry32(3);
      // blocky strata
      for (let i = 0; i < 26; i++) {
        const y = (r() * h) | 0;
        const x = (r() * w) | 0;
        const len = 6 + ((r() * 20) | 0);
        ctx.fillStyle = night ? 'rgba(20,18,30,0.55)' : 'rgba(80,60,45,0.55)';
        ctx.fillRect(x, y, len, 2);
        ctx.fillStyle = night ? 'rgba(140,140,170,0.3)' : 'rgba(255,235,200,0.35)';
        ctx.fillRect(x, y - 1, len, 1);
      }
    }),
  );
}

export function concreteWallTexture(stripe: 'hazard' | 'blue' | 'none' = 'hazard'): THREE.Texture {
  return cached('wall_' + stripe, () =>
    canvasTexture(64, 32, (ctx, w, h) => {
      noisy(ctx, w, h, [214, 214, 222], 18, 61);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(0, 0, 1, h);
      ctx.fillRect(32, 0, 1, h);
      if (stripe === 'hazard') {
        for (let x = -16; x < w + 16; x += 8) {
          ctx.fillStyle = '#ffcf1a';
          ctx.beginPath();
          ctx.moveTo(x, h);
          ctx.lineTo(x + 4, h);
          ctx.lineTo(x + 12, h - 8);
          ctx.lineTo(x + 8, h - 8);
          ctx.fill();
        }
        ctx.fillStyle = '#1a1a1a';
        ctx.fillRect(0, h - 9, w, 1);
      } else if (stripe === 'blue') {
        ctx.fillStyle = '#1e5bff';
        ctx.fillRect(0, h - 10, w, 6);
        ctx.fillStyle = '#ff2d4a';
        ctx.fillRect(0, h - 4, w, 2);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.fillRect(0, 0, w, 1);
    }),
  );
}

export function armcoTexture(): THREE.Texture {
  return cached('armco', () =>
    canvasTexture(32, 16, (ctx, w, h) => {
      ctx.fillStyle = '#b8c0cc';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#e8eef8';
      ctx.fillRect(0, 3, w, 3);
      ctx.fillStyle = '#7d8696';
      ctx.fillRect(0, 9, w, 2);
      ctx.fillStyle = '#5a6272';
      ctx.fillRect(0, 13, w, 3);
      ctx.fillStyle = '#4a5060';
      ctx.fillRect(15, 0, 2, h);
    }),
  );
}

export function fenceTexture(): THREE.Texture {
  return cached('fence', () =>
    canvasTexture(
      32,
      32,
      (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = 'rgba(200,210,220,1)';
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) if ((x + y) % 8 === 0 || (x - y + 64) % 8 === 0) ctx.fillRect(x, y, 1, 1);
        ctx.fillStyle = '#d8dde6';
        ctx.fillRect(0, 0, w, 1);
      },
      { mip: false },
    ),
  );
}

export function tunnelTexture(): THREE.Texture {
  return cached('tunnel', () =>
    canvasTexture(32, 32, (ctx, w, h) => {
      noisy(ctx, w, h, [180, 170, 150], 14, 71);
      ctx.fillStyle = 'rgba(60,50,40,0.5)';
      for (let y = 0; y < h; y += 8) ctx.fillRect(0, y, w, 1);
      for (let x = 0; x < w; x += 16) ctx.fillRect(x, 0, 1, h);
    }),
  );
}

export function railingTexture(): THREE.Texture {
  return cached('railing', () =>
    canvasTexture(
      16,
      16,
      (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#e8e8f0';
        ctx.fillRect(0, 0, w, 2);
        ctx.fillRect(0, 7, w, 1);
        ctx.fillStyle = '#c03040';
        ctx.fillRect(0, 2, w, 1);
        ctx.fillStyle = '#d0d0dc';
        ctx.fillRect(0, 0, 2, h);
        ctx.fillRect(8, 0, 1, h);
      },
      { mip: false },
    ),
  );
}

export function checkerTexture(): THREE.Texture {
  return cached('checker', () =>
    canvasTexture(16, 16, (ctx) => {
      for (let y = 0; y < 4; y++)
        for (let x = 0; x < 4; x++) {
          ctx.fillStyle = (x + y) % 2 ? '#111' : '#f4f4f4';
          ctx.fillRect(x * 4, y * 4, 4, 4);
        }
    }),
  );
}

export const BRANDS: { name: string; bg: string; fg: string[]; accent: string; icon: string }[] = [
  { name: 'KAZE TYRES', bg: '#101820', fg: PAL.gold, accent: '#ffcf1a', icon: 'tyre' },
  { name: 'BLAZE COLA', bg: '#d0102a', fg: ['#ffffff'], accent: '#ffffff', icon: 'wave' },
  { name: 'NEON OIL', bg: '#1a2aa8', fg: PAL.ice, accent: '#ff2d9b', icon: 'drop' },
  { name: 'HYPERSPARK', bg: '#ffcf1a', fg: ['#d0102a'], accent: '#101010', icon: 'bolt' },
  { name: 'SUNRISE FM', bg: '#ff6a00', fg: ['#fff7c0'], accent: '#ffe200', icon: 'sun' },
  { name: 'OKAMI RAMEN', bg: '#f4ecd2', fg: ['#c00020'], accent: '#c00020', icon: 'bowl' },
  { name: 'ZOOM FILM', bg: '#18a040', fg: ['#ffffff'], accent: '#ffe200', icon: 'circle' },
  { name: 'TURBO APEX', bg: '#2a0a55', fg: PAL.fire, accent: '#31d7ff', icon: 'stripes' },
];

/** 128 x 256 atlas, 8 boards of 128 x 32. Board i occupies v in [1-(i+1)/8, 1-i/8]. */
export function adAtlasTexture(): THREE.Texture {
  return cached('ads', () =>
    canvasTexture(
      128,
      256,
      (ctx) => {
        BRANDS.forEach((b, i) => {
          const y = i * 32;
          ctx.fillStyle = b.bg;
          ctx.fillRect(0, y, 128, 32);
          ctx.fillStyle = b.accent;
          ctx.fillRect(0, y, 128, 2);
          ctx.fillRect(0, y + 30, 128, 2);
          // icon
          const ix = 6;
          const iy = y + 8;
          ctx.fillStyle = b.accent;
          switch (b.icon) {
            case 'tyre':
              ctx.beginPath();
              ctx.arc(ix + 8, iy + 8, 8, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = b.bg;
              ctx.beginPath();
              ctx.arc(ix + 8, iy + 8, 4, 0, Math.PI * 2);
              ctx.fill();
              break;
            case 'wave':
              for (let k = 0; k < 16; k++) ctx.fillRect(ix + k, iy + 8 + Math.round(Math.sin(k / 2.5) * 4), 2, 3);
              break;
            case 'drop':
              ctx.beginPath();
              ctx.moveTo(ix + 8, iy);
              ctx.lineTo(ix + 14, iy + 10);
              ctx.arc(ix + 8, iy + 10, 6, 0, Math.PI);
              ctx.fill();
              break;
            case 'bolt':
              ctx.beginPath();
              ctx.moveTo(ix + 10, iy);
              ctx.lineTo(ix + 3, iy + 9);
              ctx.lineTo(ix + 8, iy + 9);
              ctx.lineTo(ix + 5, iy + 16);
              ctx.lineTo(ix + 14, iy + 6);
              ctx.lineTo(ix + 9, iy + 6);
              ctx.fill();
              break;
            case 'sun':
              ctx.beginPath();
              ctx.arc(ix + 8, iy + 12, 7, Math.PI, 0);
              ctx.fill();
              for (let k = 0; k < 5; k++) {
                const a = Math.PI + (k + 0.5) * (Math.PI / 5);
                ctx.fillRect(ix + 8 + Math.cos(a) * 10 - 1, iy + 12 + Math.sin(a) * 10 - 1, 2, 2);
              }
              break;
            case 'bowl':
              ctx.beginPath();
              ctx.arc(ix + 8, iy + 6, 8, 0, Math.PI);
              ctx.fill();
              ctx.fillRect(ix + 2, iy - 2, 1, 7);
              ctx.fillRect(ix + 5, iy - 3, 1, 8);
              break;
            case 'circle':
              ctx.beginPath();
              ctx.arc(ix + 8, iy + 8, 8, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = b.bg;
              ctx.fillRect(ix + 4, iy + 6, 8, 4);
              break;
            default:
              ctx.fillStyle = '#ff2d6f';
              ctx.fillRect(ix, iy, 16, 4);
              ctx.fillStyle = '#ffcf1a';
              ctx.fillRect(ix, iy + 6, 16, 4);
              ctx.fillStyle = '#31d7ff';
              ctx.fillRect(ix, iy + 12, 16, 4);
          }
          const tw = b.name.length * 8;
          const tx = 26 + Math.max(0, (100 - tw) / 2);
          drawText(ctx, b.name, tx, y + 12, { gradient: b.fg.length > 1 ? b.fg : undefined, color: b.fg[0], shadow: 'rgba(0,0,0,0.45)', spacing: 0 });
        });
      },
      { repeat: false, mip: true },
    ),
  );
}

/** Two-frame crowd atlas (64x64): frame 0 top, frame 1 bottom. */
export function crowdTexture(): THREE.Texture {
  return cached('crowd', () =>
    canvasTexture(64, 64, (ctx) => {
      const shirts = ['#ff2d4a', '#ffffff', '#ffcf1a', '#1e7bff', '#36d05a', '#ff8a00', '#ff5cc8', '#31d7ff', '#202020'];
      const skins = ['#f6c99a', '#d89a6a', '#8a5a3a', '#ffe0c0'];
      for (let f = 0; f < 2; f++) {
        const oy = f * 32;
        ctx.fillStyle = '#3a3448';
        ctx.fillRect(0, oy, 64, 32);
        const r = mulberry32(99);
        for (let row = 0; row < 4; row++) {
          for (let col = 0; col < 16; col++) {
            const x = col * 4 + (row % 2) * 2;
            const jump = f === 1 && r() < 0.45 ? -2 : 0;
            const r2 = r();
            const y = oy + row * 8 + 2 + jump + (r2 < 0.2 ? 1 : 0);
            ctx.fillStyle = shirts[(r() * shirts.length) | 0];
            ctx.fillRect(x, y + 3, 3, 4);
            ctx.fillStyle = skins[(r() * skins.length) | 0];
            ctx.fillRect(x + 1, y + 1, 2, 2);
            if (f === 1 && jump < 0) ctx.fillRect(x, y, 1, 2);
            if (r() < 0.25) {
              ctx.fillStyle = shirts[(r() * shirts.length) | 0];
              ctx.fillRect(x + 1, y, 2, 1);
            }
          }
        }
      }
    }),
  );
}

export function palmLeafTexture(): THREE.Texture {
  return cached('palm', () =>
    canvasTexture(
      64,
      16,
      (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        // frond: central rib with leaflets
        for (let x = 0; x < w; x++) {
          const t = x / w;
          const spread = Math.sin(t * Math.PI) * 7 * (1 - t * 0.4);
          for (let k = -spread; k <= spread; k++) {
            const y = Math.round(h / 2 + k + (x % 4 === 0 ? 0 : 0));
            if ((x + Math.abs(k | 0)) % 3 === 0 && Math.abs(k) > 1) continue;
            ctx.fillStyle = Math.abs(k) < 1.5 ? '#2f7a1a' : k < 0 ? '#5ad030' : '#3ea824';
            ctx.fillRect(x, y, 1, 1);
          }
        }
        ctx.fillStyle = '#8a6a2a';
        ctx.fillRect(0, h / 2, w * 0.95, 1);
      },
      { repeat: false, mip: false },
    ),
  );
}

export function foliageTexture(night = false): THREE.Texture {
  return cached('foliage' + night, () =>
    canvasTexture(32, 32, (ctx, w, h) => {
      noisy(ctx, w, h, night ? [24, 50, 40] : [46, 130, 48], 40, 81);
      const r = mulberry32(8);
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = night ? 'rgba(60,110,90,0.5)' : 'rgba(140,220,80,0.6)';
        ctx.fillRect((r() * w) | 0, (r() * h) | 0, 2, 1);
      }
    }),
  );
}

export function barkTexture(): THREE.Texture {
  return cached('bark', () =>
    canvasTexture(16, 16, (ctx, w, h) => {
      noisy(ctx, w, h, [140, 100, 60], 30, 91);
      ctx.fillStyle = 'rgba(70,45,20,0.6)';
      for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
    }),
  );
}

export function windowsTexture(kind: 'day' | 'night' | 'hotel'): THREE.Texture {
  return cached('win_' + kind, () =>
    canvasTexture(32, 64, (ctx, w, h) => {
      const r = mulberry32(kind === 'night' ? 123 : 77);
      if (kind === 'night') {
        ctx.fillStyle = '#141420';
        ctx.fillRect(0, 0, w, h);
        for (let y = 2; y < h; y += 4)
          for (let x = 1; x < w; x += 4) {
            const v = r();
            ctx.fillStyle = v < 0.45 ? '#ffe08a' : v < 0.55 ? '#9ad8ff' : v < 0.6 ? '#ff9ad0' : '#1e2030';
            ctx.fillRect(x, y, 2, 2);
          }
      } else {
        const wall = kind === 'hotel' ? [246, 238, 222] : [228, 220, 206];
        noisy(ctx, w, h, wall as [number, number, number], 10, 33);
        for (let y = 3; y < h; y += 6)
          for (let x = 2; x < w; x += 5) {
            ctx.fillStyle = r() < 0.15 ? '#ffe9a0' : kind === 'hotel' ? '#3aa8d8' : '#4a6a9a';
            ctx.fillRect(x, y, 3, 3);
            ctx.fillStyle = 'rgba(255,255,255,0.6)';
            ctx.fillRect(x, y, 1, 1);
          }
        if (kind === 'hotel') {
          ctx.fillStyle = 'rgba(255,120,80,0.35)';
          for (let y = 8; y < h; y += 6) ctx.fillRect(0, y, w, 1);
        }
      }
    }),
  );
}

export function waterTexture(night = false): THREE.Texture {
  return cached('water' + night, () =>
    canvasTexture(64, 64, (ctx, w, h) => {
      noisy(ctx, w, h, night ? [16, 30, 60] : [22, 120, 210], 18, 111);
      const r = mulberry32(12);
      for (let i = 0; i < 70; i++) {
        const x = (r() * w) | 0;
        const y = (r() * h) | 0;
        ctx.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.55)' : 'rgba(120,220,255,0.6)';
        ctx.fillRect(x, y, 2 + ((r() * 4) | 0), 1);
      }
    }),
  );
}

export function waterfallTexture(): THREE.Texture {
  return cached('waterfall', () =>
    canvasTexture(32, 64, (ctx, w, h) => {
      noisy(ctx, w, h, [170, 225, 255], 40, 121);
      const r = mulberry32(13);
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = r() < 0.6 ? 'rgba(255,255,255,0.9)' : 'rgba(90,170,230,0.7)';
        ctx.fillRect((r() * w) | 0, (r() * h) | 0, 1, 4 + ((r() * 10) | 0));
      }
    }),
  );
}

export function chevronTexture(): THREE.Texture {
  return cached('chevron', () =>
    canvasTexture(
      32,
      32,
      (ctx, w, h) => {
        ctx.fillStyle = '#ffd21f';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#101010';
        for (const ox of [2, 14]) {
          ctx.beginPath();
          ctx.moveTo(ox, 4);
          ctx.lineTo(ox + 6, 4);
          ctx.lineTo(ox + 14, 16);
          ctx.lineTo(ox + 6, 28);
          ctx.lineTo(ox, 28);
          ctx.lineTo(ox + 8, 16);
          ctx.fill();
        }
        ctx.strokeStyle = '#101010';
        ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
      },
      { repeat: false },
    ),
  );
}

export function reflectorTexture(): THREE.Texture {
  return cached('reflector', () =>
    canvasTexture(4, 8, (ctx) => {
      ctx.fillStyle = '#ffb020';
      ctx.fillRect(0, 0, 4, 8);
      ctx.fillStyle = '#fff0a0';
      ctx.fillRect(1, 1, 2, 3);
    }),
  );
}

export function cloudTexture(variant: number): THREE.Texture {
  return cached('cloud' + variant, () =>
    canvasTexture(
      96,
      48,
      (ctx, w, h) => {
        const r = mulberry32(200 + variant * 17);
        ctx.clearRect(0, 0, w, h);
        const blobs: [number, number, number][] = [];
        const n = 6 + ((r() * 5) | 0);
        for (let i = 0; i < n; i++) {
          const t = (i + 0.5) / n;
          const bx = 12 + t * (w - 24) + (r() - 0.5) * 8;
          const rad = 8 + Math.sin(t * Math.PI) * 12 + r() * 6;
          const by = h - 8 - rad * 0.75 + (r() - 0.5) * 4;
          blobs.push([bx, by, rad]);
        }
        // shaded pixel cloud: shadow, body, highlight
        const layers: [string, number, number][] = [
          ['#9cb8e8', 0, 2],
          ['#d8e8ff', 0, 0],
          ['#ffffff', -2, -2],
        ];
        for (const [col, dx, dy] of layers) {
          ctx.fillStyle = col;
          for (const [bx, by, rad] of blobs) {
            const rr = col === '#ffffff' ? rad * 0.72 : rad;
            for (let y = -rr; y <= rr; y++)
              for (let x = -rr; x <= rr; x++) {
                if (x * x + y * y <= rr * rr) ctx.fillRect(Math.round(bx + x + dx), Math.round(by + y + dy), 1, 1);
              }
          }
        }
        // flat bottom
        ctx.clearRect(0, h - 6, w, 6);
        ctx.fillStyle = '#9cb8e8';
        for (const [bx, , rad] of blobs) ctx.fillRect(Math.round(bx - rad), h - 8, Math.round(rad * 2), 2);
      },
      { repeat: false, mip: false },
    ),
  );
}

export function glowTexture(): THREE.Texture {
  return cached('glow', () =>
    canvasTexture(
      32,
      32,
      (ctx, w, h) => {
        const img = ctx.createImageData(w, h);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const dx = (x + 0.5 - w / 2) / (w / 2);
            const dy = (y + 0.5 - h / 2) / (h / 2);
            const d = Math.sqrt(dx * dx + dy * dy);
            let a = Math.max(0, 1 - d);
            a = Math.pow(a, 1.6);
            a = Math.round(a * 6) / 6; // posterised glow
            const i = (y * w + x) * 4;
            img.data[i] = 255;
            img.data[i + 1] = 255;
            img.data[i + 2] = 255;
            img.data[i + 3] = a * 255;
          }
        ctx.putImageData(img, 0, 0);
      },
      { repeat: false, mip: false },
    ),
  );
}

export function smokeTexture(): THREE.Texture {
  return cached('smoke', () =>
    canvasTexture(
      16,
      16,
      (ctx, w, h) => {
        const img = ctx.createImageData(w, h);
        const r = mulberry32(5);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const dx = (x + 0.5 - 8) / 8;
            const dy = (y + 0.5 - 8) / 8;
            const d = Math.sqrt(dx * dx + dy * dy);
            const a = d < 0.9 ? (d < 0.6 ? 1 : 0.6) * (0.75 + r() * 0.25) : 0;
            const sh = dy > 0.2 ? 200 : 245;
            const i = (y * w + x) * 4;
            img.data[i] = sh;
            img.data[i + 1] = sh;
            img.data[i + 2] = sh + 8;
            img.data[i + 3] = a * 255;
          }
        ctx.putImageData(img, 0, 0);
      },
      { repeat: false, mip: false },
    ),
  );
}

export function shadowTexture(): THREE.Texture {
  return cached('shadow', () =>
    canvasTexture(
      16,
      32,
      (ctx, w, h) => {
        const img = ctx.createImageData(w, h);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const dx = (x + 0.5 - w / 2) / (w / 2);
            const dy = (y + 0.5 - h / 2) / (h / 2);
            const d = Math.max(Math.abs(dx) * 1.05, Math.abs(dy));
            const a = d < 0.8 ? 0.62 : d < 1 ? 0.3 : 0;
            const i = (y * w + x) * 4;
            img.data[i + 3] = a * 255;
          }
        ctx.putImageData(img, 0, 0);
      },
      { repeat: false, mip: false },
    ),
  );
}

export function detailTexture(): THREE.Texture {
  return cached('detail', () =>
    canvasTexture(64, 64, (ctx, w, h) => {
      noisy(ctx, w, h, [226, 226, 226], 46, 141);
      const r = mulberry32(14);
      for (let i = 0; i < 50; i++) {
        ctx.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.18)';
        ctx.fillRect((r() * w) | 0, (r() * h) | 0, 2, 2);
      }
    }),
  );
}

export function rimTexture(): THREE.Texture {
  return cached('rim', () =>
    canvasTexture(
      32,
      32,
      (ctx, w, h) => {
        ctx.fillStyle = '#202024';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#d8dce6';
        ctx.beginPath();
        ctx.arc(16, 16, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3a3c44';
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2 + 0.3;
          ctx.beginPath();
          ctx.moveTo(16 + Math.cos(a) * 4, 16 + Math.sin(a) * 4);
          ctx.lineTo(16 + Math.cos(a + 0.45) * 13, 16 + Math.sin(a + 0.45) * 13);
          ctx.lineTo(16 + Math.cos(a + 0.95) * 13, 16 + Math.sin(a + 0.95) * 13);
          ctx.fill();
        }
        ctx.fillStyle = '#9aa0ac';
        ctx.beginPath();
        ctx.arc(16, 16, 4, 0, Math.PI * 2);
        ctx.fill();
      },
      { repeat: false, mip: false },
    ),
  );
}

export function numberTexture(num: number, ring: string): THREE.Texture {
  return cached('num' + num + ring, () =>
    canvasTexture(
      32,
      32,
      (ctx) => {
        ctx.clearRect(0, 0, 32, 32);
        ctx.fillStyle = ring;
        ctx.beginPath();
        ctx.arc(16, 16, 15.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(16, 16, 13, 0, Math.PI * 2);
        ctx.fill();
        const s = String(num);
        drawText(ctx, s, 16, 12, { color: '#101010' }, 'center');
      },
      { repeat: false, mip: false },
    ),
  );
}

export function logoTexture(): THREE.Texture {
  return cached('logo', () =>
    canvasTexture(
      256,
      64,
      (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        drawText(ctx, 'TURBO', 128, 4, { scale: 3, gradient: PAL.fire, outline: '#2a0a55' }, 'center');
        drawText(ctx, 'APEX 98', 128, 34, { scale: 3, gradient: PAL.ice, outline: '#2a0a55' }, 'center');
      },
      { repeat: false, mip: true },
    ),
  );
}

/** Night skyline strip with lit windows; alpha above the rooftops. */
export function skylineTexture(): THREE.Texture {
  return cached('skyline', () =>
    canvasTexture(
      512,
      96,
      (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        const r = mulberry32(404);
        let x = 0;
        while (x < w) {
          const bw = 10 + ((r() * 26) | 0);
          const bh = 18 + ((r() * (h - 26)) | 0) * (r() < 0.2 ? 1 : 0.7);
          const top = h - bh;
          ctx.fillStyle = r() < 0.5 ? '#0c0c1a' : '#12122a';
          ctx.fillRect(x, top, bw, bh);
          // windows
          for (let wy = top + 3; wy < h - 2; wy += 3)
            for (let wx = x + 2; wx < x + bw - 2; wx += 3) {
              const v = r();
              if (v < 0.42) {
                ctx.fillStyle = v < 0.3 ? '#ffd87a' : v < 0.36 ? '#bfe6ff' : '#ff8ad0';
                ctx.fillRect(wx, wy, 1, 1);
              }
            }
          if (r() < 0.25) {
            ctx.fillStyle = '#ff3040';
            ctx.fillRect(x + (bw >> 1), top - 3, 1, 3);
          }
          if (r() < 0.12) {
            // neon sign
            ctx.fillStyle = r() < 0.5 ? '#ff2d9b' : '#31d7ff';
            ctx.fillRect(x + 2, top + 4, bw - 4, 2);
          }
          x += bw + ((r() * 3) | 0);
        }
        // tower
        ctx.fillStyle = '#18182e';
        ctx.fillRect(300, 8, 4, h - 8);
        ctx.fillStyle = '#ff5030';
        ctx.fillRect(298, 22, 8, 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(301, 4, 2, 4);
      },
      { repeat: true, mip: false },
    ),
  );
}

export function startLightsTexture(): THREE.Texture {
  return cached('startboard', () =>
    canvasTexture(
      64,
      16,
      (ctx, w, h) => {
        ctx.fillStyle = '#101018';
        ctx.fillRect(0, 0, w, h);
        drawText(ctx, 'START', 32, 4, { color: '#ffffff' }, 'center');
      },
      { repeat: false, mip: false },
    ),
  );
}

export function bannerTexture(text: string, bg: string, fg: string[]): THREE.Texture {
  return cached('banner' + text + bg, () =>
    canvasTexture(
      128,
      16,
      (ctx, w, h) => {
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = 'rgba(255,255,255,0.4)';
        ctx.fillRect(0, 0, w, 1);
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.fillRect(0, h - 1, w, 1);
        drawText(ctx, text, w / 2, 4, { gradient: fg.length > 1 ? fg : undefined, color: fg[0], shadow: 'rgba(0,0,0,0.5)' }, 'center');
      },
      { repeat: false, mip: true },
    ),
  );
}
