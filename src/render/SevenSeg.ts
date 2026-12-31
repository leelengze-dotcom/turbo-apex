/** Chunky seven-segment digits for the speedometer and timer. */
const SEGS: Record<string, string> = {
  '0': 'abcdef',
  '1': 'bc',
  '2': 'abged',
  '3': 'abgcd',
  '4': 'fgbc',
  '5': 'afgcd',
  '6': 'afgedc',
  '7': 'abc',
  '8': 'abcdefg',
  '9': 'abcdfg',
  '-': 'g',
  ' ': '',
};

function seg(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, t: number, s: string): void {
  const ht = t / 2;
  const m = y + h / 2;
  ctx.beginPath();
  switch (s) {
    case 'a':
      hseg(ctx, x + ht, y + ht, w - t, ht);
      break;
    case 'g':
      hseg(ctx, x + ht, m, w - t, ht);
      break;
    case 'd':
      hseg(ctx, x + ht, y + h - ht, w - t, ht);
      break;
    case 'f':
      vseg(ctx, x + ht, y + ht, h / 2 - ht, ht);
      break;
    case 'b':
      vseg(ctx, x + w - ht, y + ht, h / 2 - ht, ht);
      break;
    case 'e':
      vseg(ctx, x + ht, m, h / 2 - ht, ht);
      break;
    case 'c':
      vseg(ctx, x + w - ht, m, h / 2 - ht, ht);
      break;
  }
  ctx.fill();
}

function hseg(ctx: CanvasRenderingContext2D, x: number, cy: number, len: number, ht: number): void {
  const g = 1;
  ctx.moveTo(x + g, cy);
  ctx.lineTo(x + g + ht, cy - ht);
  ctx.lineTo(x + len - g - ht, cy - ht);
  ctx.lineTo(x + len - g, cy);
  ctx.lineTo(x + len - g - ht, cy + ht);
  ctx.lineTo(x + g + ht, cy + ht);
  ctx.closePath();
}

function vseg(ctx: CanvasRenderingContext2D, cx: number, y: number, len: number, ht: number): void {
  const g = 1;
  ctx.moveTo(cx, y + g);
  ctx.lineTo(cx + ht, y + g + ht);
  ctx.lineTo(cx + ht, y + len - g - ht);
  ctx.lineTo(cx, y + len - g);
  ctx.lineTo(cx - ht, y + len - g - ht);
  ctx.lineTo(cx - ht, y + g + ht);
  ctx.closePath();
}

export interface SegStyle {
  w: number;
  h: number;
  t: number;
  gap?: number;
  on: string;
  off?: string;
  outline?: string;
  /** Italic slant in pixels across the digit height. */
  slant?: number;
}

/** Draw a string of digits right-aligned so that the right edge is at x. Returns width. */
export function drawSevenSeg(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, st: SegStyle, align: 'left' | 'right' | 'center' = 'right'): number {
  const gap = st.gap ?? Math.max(2, Math.round(st.w * 0.22));
  const total = text.length * st.w + (text.length - 1) * gap;
  let cx = align === 'right' ? x - total : align === 'center' ? x - total / 2 : x;
  ctx.save();
  if (st.slant) ctx.setTransform(1, 0, -st.slant / st.h, 1, st.slant * ((y + st.h) / st.h), 0);
  for (const ch of text) {
    const lit = SEGS[ch] ?? '';
    if (st.outline) {
      ctx.fillStyle = st.outline;
      for (const s of 'abcdefg') {
        if (!lit.includes(s)) continue;
        for (const [ox, oy] of [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
          [1, 1],
        ])
          seg(ctx, cx + ox, y + oy, st.w, st.h, st.t + 1, s);
      }
    }
    for (const s of 'abcdefg') {
      const on = lit.includes(s);
      if (!on && !st.off) continue;
      ctx.fillStyle = on ? st.on : st.off!;
      seg(ctx, cx, y, st.w, st.h, st.t, s);
    }
    cx += st.w + gap;
  }
  ctx.restore();
  return total;
}
