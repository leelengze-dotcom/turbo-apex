import { drawText, PAL, textWidth } from '../render/PixelFont';
import type { Ctx } from './draw';

const SKEW = -0.22;

interface Layer {
  /** Letters + swoosh, drawn once per scale. */
  art: HTMLCanvasElement;
  /** Per-frame copy that receives the glint. */
  work: HTMLCanvasElement;
  /** Where the logo's (cx, y) anchor sits inside the layer. */
  ax: number;
  ay: number;
  w1: number;
  w2: number;
  /** Swoosh top, in layer coordinates. */
  sy: number;
}

const layers = new Map<number, Layer>();

function layerFor(scale: number): Layer {
  const hit = layers.get(scale);
  if (hit) return hit;
  const s1 = Math.round(5 * scale);
  const s2 = Math.round(6 * scale);
  const w1 = textWidth('TURBO', { scale: s1 });
  const w2 = textWidth('APEX', { scale: s2 });
  const ax = Math.round(w2 / 2 + 40 * scale);
  const ay = Math.round(8 * scale);
  const art = document.createElement('canvas');
  art.width = Math.round(ax + Math.max(w1, w2) + 60 * scale);
  art.height = Math.round(ay + 110 * scale);
  const ctx = art.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  // italic transform around the logo baseline
  const base = ay + 40 * scale;
  ctx.setTransform(1, 0, SKEW, 1, -SKEW * base, 0);
  drawText(ctx, 'TURBO', ax - w2 / 2 - 4 * scale, ay, { scale: s1, gradient: PAL.ice, outline: '#0a0420', shadow: 'rgba(0,0,0,0.6)' });
  drawText(ctx, 'APEX', ax - w2 / 2 + 8 * scale, ay + 38 * scale, { scale: s2, gradient: PAL.fire, outline: '#0a0420', shadow: 'rgba(0,0,0,0.6)' });
  // chrome swoosh under APEX
  const sy = Math.round(ay + 38 * scale + 7 * s2 + 6 * scale);
  ctx.fillStyle = '#0a0420';
  ctx.fillRect(Math.round(ax - w2 / 2 - 6 * scale), sy - 1, Math.round(w2 + 30 * scale), Math.round(6 * scale) + 2);
  const grad = ctx.createLinearGradient(0, sy, 0, sy + 6 * scale);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.5, '#8fa0d0');
  grad.addColorStop(1, '#ffffff');
  ctx.fillStyle = grad;
  ctx.fillRect(Math.round(ax - w2 / 2 - 5 * scale), sy, Math.round(w2 + 28 * scale), Math.round(6 * scale));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const work = document.createElement('canvas');
  work.width = art.width;
  work.height = art.height;
  const layer: Layer = { art, work, ax, ay, w1, w2, sy };
  layers.set(scale, layer);
  return layer;
}

/** The TURBO APEX '98 logotype: chunky italic letters, chrome swoosh, pink badge. */
export function drawLogo(ctx: Ctx, cx: number, y: number, t: number, scale = 1): void {
  const L = layerFor(scale);
  const { w1, w2 } = L;
  ctx.save();
  // speed lines behind
  ctx.fillStyle = 'rgba(255,90,200,0.55)';
  for (let i = 0; i < 6; i++) {
    const ly = y + 10 * scale + i * 9 * scale;
    const lw = (60 + ((i * 37) % 50)) * scale;
    const off = ((t * 220 + i * 53) % (90 * scale)) - 40 * scale;
    ctx.fillRect(Math.round(cx - w2 / 2 - lw - off), Math.round(ly), Math.round(lw), Math.max(1, Math.round(2 * scale)));
  }
  // letters with a glint sweeping across them (painted only onto the letters and swoosh)
  const wctx = L.work.getContext('2d')!;
  wctx.clearRect(0, 0, L.work.width, L.work.height);
  wctx.drawImage(L.art, 0, 0);
  const gx = L.ax - w2 / 2 + (((t * 0.6) % 1.6) - 0.3) * (w2 + 60 * scale);
  wctx.globalCompositeOperation = 'source-atop';
  wctx.setTransform(1, 0, SKEW, 1, -SKEW * (L.ay + 40 * scale), 0);
  wctx.fillStyle = 'rgba(255,255,255,0.85)';
  wctx.fillRect(Math.round(gx), L.sy - Math.round(80 * scale), Math.round(3 * scale), Math.round(86 * scale));
  wctx.setTransform(1, 0, 0, 1, 0, 0);
  wctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(L.work, Math.round(cx - L.ax), Math.round(y - L.ay));
  // '98 badge, clear of the italic O of TURBO
  const turboRight = cx - w2 / 2 - 4 * scale + w1 + 9 * scale;
  const bx = turboRight + 16 * scale;
  const by = y + 4 * scale;
  const pulse = 1 + Math.sin(t * 6) * 0.06;
  const bs = Math.max(1, Math.round(3 * scale * pulse));
  ctx.fillStyle = '#ff2d9b';
  ctx.beginPath();
  ctx.arc(bx + 6 * scale, by + 11 * scale, 19 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#fff36b';
  ctx.lineWidth = Math.max(1, 2 * scale);
  ctx.stroke();
  drawText(ctx, "'98", bx + 6 * scale, by + 11 * scale - (7 * bs) / 2, { scale: bs, gradient: PAL.gold, outline: '#3a0030' }, 'center');
  ctx.restore();
}
