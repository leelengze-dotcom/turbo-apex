import { drawText, PAL, textWidth, type Align, type TextStyle } from '../render/PixelFont';

export type Ctx = CanvasRenderingContext2D;

export const RAINBOW = [PAL.fire, PAL.gold, PAL.lime, PAL.ice, PAL.pink];

/** Cycle through palettes over time. */
export function cyclePal(t: number, hz = 6): string[] {
  return RAINBOW[Math.floor(t * hz) % RAINBOW.length];
}

export function blink(t: number, hz = 2, duty = 0.5): boolean {
  return (t * hz) % 1 < duty;
}

export function text(ctx: Ctx, s: string, x: number, y: number, style: TextStyle, align: Align = 'left'): number {
  return drawText(ctx, s, x, y, style, align);
}

/** Big headline with outline + drop shadow. */
export function headline(ctx: Ctx, s: string, x: number, y: number, scale: number, pal: string[], align: Align = 'center', spacing = 0): number {
  return drawText(ctx, s, x, y, { scale, gradient: pal, outline: '#10061e', shadow: 'rgba(0,0,0,0.55)', spacing }, align);
}

export function label(ctx: Ctx, s: string, x: number, y: number, color = '#ffffff', align: Align = 'left', scale = 1): number {
  return drawText(ctx, s, x, y, { scale, color, outline: '#000000' }, align);
}

export { textWidth, PAL };

/** Chunky bevelled panel (90s menu box). */
export function panel(ctx: Ctx, x: number, y: number, w: number, h: number, fill = 'rgba(16,10,60,0.82)', edge = '#7fd8ff', dark = '#141038'): void {
  x = Math.round(x);
  y = Math.round(y);
  w = Math.round(w);
  h = Math.round(h);
  ctx.fillStyle = dark;
  ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = edge;
  ctx.fillRect(x, y, w, 1);
  ctx.fillRect(x, y, 1, h);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(x, y + h - 1, w, 1);
  ctx.fillRect(x + w - 1, y, 1, h);
}

/** Slanted racing banner strip. */
export function slantBar(ctx: Ctx, x: number, y: number, w: number, h: number, color: string, slant = 10): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x + slant, y);
  ctx.lineTo(x + w + slant, y);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fill();
}

/** Segmented stat bar. */
export function statBar(ctx: Ctx, x: number, y: number, segs: number, value: number, colors: string[], segW = 9, segH = 8): void {
  for (let i = 0; i < segs; i++) {
    const on = i < value;
    ctx.fillStyle = '#000';
    ctx.fillRect(x + i * (segW + 2) - 1, y - 1, segW + 2, segH + 2);
    ctx.fillStyle = on ? colors[Math.min(colors.length - 1, Math.floor((i / segs) * colors.length))] : '#2a2448';
    ctx.fillRect(x + i * (segW + 2), y, segW, segH);
    if (on) {
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillRect(x + i * (segW + 2), y, segW, 2);
    }
  }
}

/** Difficulty stars. */
export function stars(ctx: Ctx, x: number, y: number, n: number, max: number, scale = 1): void {
  for (let i = 0; i < max; i++) drawText(ctx, '★', x + i * 9 * scale, y, { scale, gradient: i < n ? PAL.gold : ['#3a3460'], outline: '#000' });
}

/** Rotating sunburst background. */
export function sunburst(ctx: Ctx, cx: number, cy: number, r: number, t: number, a: string, b: string, rays = 16): void {
  ctx.fillStyle = a;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  ctx.fillStyle = b;
  const step = (Math.PI * 2) / rays;
  for (let i = 0; i < rays; i += 1) {
    if (i % 2) continue;
    const a0 = t + i * step;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a0) * r * 1.5, cy + Math.sin(a0) * r * 1.5);
    ctx.lineTo(cx + Math.cos(a0 + step) * r * 1.5, cy + Math.sin(a0 + step) * r * 1.5);
    ctx.closePath();
    ctx.fill();
  }
}

/** Scrolling checkered strip. */
export function checkerStrip(ctx: Ctx, x: number, y: number, w: number, h: number, offset: number, size = 8, c1 = '#ffffff', c2 = '#111111'): void {
  const rows = Math.ceil(h / size);
  const off = ((offset % (size * 2)) + size * 2) % (size * 2);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  for (let r = 0; r < rows; r++) {
    for (let cxp = x - size * 2 + off; cxp < x + w; cxp += size) {
      const idx = Math.floor((cxp - x + size * 4 - off) / size) + r;
      ctx.fillStyle = idx % 2 === 0 ? c1 : c2;
      ctx.fillRect(Math.round(cxp), y + r * size, size, size);
    }
  }
  ctx.restore();
}

/** Vertical gradient fill. */
export function vgrad(ctx: Ctx, x: number, y: number, w: number, h: number, stops: string[]): void {
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  stops.forEach((c, i) => g.addColorStop(i / Math.max(1, stops.length - 1), c));
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
}

/** Classic synth sunset: banded sun + perspective grid. */
export function retroSunset(ctx: Ctx, W: number, H: number, t: number, horizon: number): void {
  vgrad(ctx, 0, 0, W, horizon, ['#12043a', '#3a0b6e', '#a01870', '#ff5a3c', '#ffb43a']);
  const cx = W / 2;
  const r = 70;
  for (let y = -r; y < 0; y += 1) {
    const band = Math.floor((y + r) / 6);
    if (y > -30 && band % 2 === 1 && (y + r) % 6 < 2 + ((y + 30) / 30) * -3 + 3) continue;
    const half = Math.sqrt(r * r - y * y);
    const k = (y + r) / r;
    ctx.fillStyle = k < 0.5 ? '#fff36b' : k < 0.75 ? '#ffb000' : '#ff6a3c';
    ctx.fillRect(Math.round(cx - half), Math.round(horizon + y), Math.round(half * 2), 1);
  }
  vgrad(ctx, 0, horizon, W, H - horizon, ['#2a0850', '#14042e']);
  ctx.strokeStyle = '#ff3cc8';
  ctx.lineWidth = 1;
  for (let i = 0; i < 14; i++) {
    const z = (i + ((t * 2) % 1)) / 14;
    const y = horizon + Math.pow(z, 2.2) * (H - horizon);
    ctx.globalAlpha = 0.25 + z * 0.75;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(W, Math.round(y) + 0.5);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  for (let i = -12; i <= 12; i++) {
    ctx.beginPath();
    ctx.moveTo(cx + i * 6, horizon);
    ctx.lineTo(cx + i * 90, H);
    ctx.stroke();
  }
}
