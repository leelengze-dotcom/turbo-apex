import { clamp, formatRaceTime } from '../core/math';
import { drawText, PAL } from '../render/PixelFont';
import { drawSevenSeg } from '../render/SevenSeg';
import type { Race, RaceCar } from '../race/Race';
import type { Track } from '../track/Track';
import { blink, cyclePal, headline, label, type Ctx } from './draw';

export type MsgKind = 'checkpoint' | 'final' | 'count' | 'go' | 'goal' | 'timeup' | 'hurry' | 'lap' | 'info' | 'launch';

interface Msg {
  kind: MsgKind;
  text: string;
  sub: string;
  t: number;
  dur: number;
}

const ORD = ['TH', 'ST', 'ND', 'RD', 'TH', 'TH', 'TH', 'TH', 'TH', 'TH'];

/** In-race heads-up display, drawn on the low-res HUD canvas. */
export class Hud {
  private msgs: Msg[] = [];
  private map: { x: number; y: number }[] = [];
  private mapW = 0;
  private mapH = 0;
  private mapScale = 1;
  private mapCx = 0;
  private mapCz = 0;
  private time = 0;
  private lastTime = 99;
  private timePulse = 0;
  private lapSplit: { text: string; best: boolean; t: number } | null = null;
  private posPulse = 0;
  private lastPos = 0;
  private driftShow = 0;
  private driftTime = 0;

  setTrack(track: Track, w = 92, h = 92): void {
    this.mapW = w;
    this.mapH = h;
    const sx = track.maxX - track.minX;
    const sz = track.maxZ - track.minZ;
    // view from above with +Z downwards, X mirrored so the map matches driving view (east=right)
    this.mapScale = Math.min((w - 8) / sx, (h - 8) / sz);
    this.mapCx = (track.maxX + track.minX) / 2;
    this.mapCz = (track.maxZ + track.minZ) / 2;
    this.map = [];
    for (let i = 0; i < track.n; i += 4) this.map.push(this.mapPoint(track.px[i], track.pz[i]));
    this.msgs = [];
    this.lapSplit = null;
  }

  private mapPoint(x: number, z: number): { x: number; y: number } {
    return { x: -(x - this.mapCx) * this.mapScale, y: -(z - this.mapCz) * this.mapScale };
  }

  message(kind: MsgKind, text: string, sub = '', dur = 2): void {
    // replace any message of the same kind
    this.msgs = this.msgs.filter((m) => m.kind !== kind && !(kind === 'go' && m.kind === 'count'));
    this.msgs.push({ kind, text, sub, t: 0, dur });
  }

  lap(time: number, best: boolean): void {
    this.lapSplit = { text: formatRaceTime(time * 1000), best, t: 0 };
  }

  drift(time: number): void {
    this.driftShow = 1.8;
    this.driftTime = time;
  }

  clear(): void {
    this.msgs = [];
    this.lapSplit = null;
  }

  update(dt: number): void {
    this.time += dt;
    for (const m of this.msgs) m.t += dt;
    this.msgs = this.msgs.filter((m) => m.t < m.dur);
    if (this.lapSplit) {
      this.lapSplit.t += dt;
      if (this.lapSplit.t > 3.5) this.lapSplit = null;
    }
    this.timePulse = Math.max(0, this.timePulse - dt * 3);
    this.posPulse = Math.max(0, this.posPulse - dt * 2.5);
    this.driftShow = Math.max(0, this.driftShow - dt);
  }

  draw(ctx: Ctx, W: number, H: number, race: Race, car: RaceCar, opts: { manual: boolean; showGauges: boolean }): void {
    const t = this.time;
    const p = car.phys;
    const demo = race.opts.demo;
    // ------------------------------------------------------------ TIME (top centre); online: the rival
    if (!demo && race.opts.online) {
      const rv = race.rival;
      if (rv) {
        const gap = rv.progress - car.progress;
        headline(ctx, 'RIVAL', W / 2, 6, 1, PAL.pink);
        const rp = rv.place || 8;
        drawText(ctx, `${rp}${ORD[rp % 10] ?? 'TH'}`, W / 2, 17, { scale: 3, gradient: PAL.pink, outline: '#10061e' }, 'center');
        const m = Math.round(Math.abs(gap));
        const txt = rv.finished ? 'FINISHED' : m < 3 ? 'SIDE BY SIDE' : gap > 0 ? `${m}M AHEAD` : `${m}M BEHIND`;
        label(ctx, txt, W / 2, 44, gap > 0 ? '#ff9be0' : '#8ff0ff', 'center');
      }
    } else if (!demo) {
      const tl = Math.max(0, race.timeLeft);
      const secs = Math.ceil(tl - 1e-6);
      if (secs > this.lastTime) this.timePulse = 1;
      this.lastTime = secs;
      const low = tl <= 10 && race.phase === 'racing';
      const show = !low || blink(t, 3, 0.7);
      headline(ctx, 'TIME', W / 2, 6, 1, low ? PAL.red : PAL.gold);
      if (show) {
        const sc = 1 + this.timePulse * 0.25;
        const st = { w: Math.round(24 * sc), h: Math.round(42 * sc), t: Math.round(6 * sc), on: low ? '#ff3020' : this.timePulse > 0 ? '#ffffff' : '#ffe020', off: 'rgba(60,40,0,0.35)', outline: '#120400', slant: 5 };
        drawSevenSeg(ctx, String(Math.min(99, secs)).padStart(2, '0'), W / 2, 17, st, 'center');
      }
    }

    // ------------------------------------------------------------ LAP (top left)
    const lapNow = Math.min(race.laps, car.laps + 1);
    // wider screens bend more at the CRT corners: keep side elements inside the safe area
    const SX = Math.max(0, Math.round((W - 512) * 0.07));
    const LX = 20 + SX;
    label(ctx, 'LAP', LX, 14, '#7fe8ff');
    drawText(ctx, `${lapNow}`, LX + 28, 10, { scale: 2, gradient: PAL.ice, outline: '#000' });
    drawText(ctx, `/${race.laps}`, LX + 46, 17, { scale: 1, color: '#ffffff', outline: '#000' });
    // lap times
    let ly = 34;
    const curLap = car.gate > 0 && !car.finished ? race.raceTime - car.lapStart : 0;
    car.lapTimes.forEach((lt, i) => {
      label(ctx, `${i + 1}`, LX, ly, '#9a98c8');
      label(ctx, formatRaceTime(lt * 1000), LX + 12, ly, '#d8d8ff');
      ly += 10;
    });
    if (!car.finished && race.phase !== 'intro' && race.phase !== 'countdown') {
      label(ctx, `${lapNow}`, LX, ly, '#ffe020');
      label(ctx, formatRaceTime(curLap * 1000), LX + 12, ly, '#ffffff');
    }

    // ------------------------------------------------------------ POSITION (top right)
    const pos = car.place || 8;
    if (pos !== this.lastPos) {
      if (this.lastPos !== 0) this.posPulse = 1;
      this.lastPos = pos;
    }
    const px = W - 22 - SX;
    const big = pos === 1 ? cyclePal(t, 4) : PAL.fire;
    const ps = this.posPulse > 0 ? 6 : 5;
    drawText(ctx, `${pos}`, px - 34, 10 - (ps - 5) * 3, { scale: ps, gradient: big, outline: '#10061e', shadow: 'rgba(0,0,0,0.5)' }, 'right');
    drawText(ctx, ORD[pos % 10] ?? 'TH', px - 30, 12, { scale: 2, gradient: big, outline: '#10061e' });
    label(ctx, `/${race.cars.length}`, px - 30 + 17, 30, '#ffffff');
    label(ctx, 'POS', px - 30 - 40, 52, '#7fe8ff');

    // ------------------------------------------------------------ MINIMAP (right)
    this.drawMap(ctx, W - this.mapW - 16 - SX, 64, race, car);

    // ------------------------------------------------------------ SPEED + RPM (bottom right)
    if (opts.showGauges) this.drawGauges(ctx, W - SX, H, car, opts.manual);

    // ------------------------------------------------------------ status lines (bottom left)
    let by = H - 30;
    if (p.slipstream > 0.35 && p.speed > 25 && blink(t, 4, 0.75)) {
      headline(ctx, 'SLIPSTREAM', 24 + SX, by, 1, PAL.ice, 'left');
      by -= 12;
    }
    if (p.drift && p.driftTime > 0.4) {
      headline(ctx, `DRIFT ${p.driftTime.toFixed(1)}`, 24 + SX, by, 1, PAL.pink, 'left');
      by -= 12;
    } else if (this.driftShow > 0) {
      const good = this.driftTime > 3 ? 'GREAT DRIFT!' : 'NICE DRIFT!';
      headline(ctx, good, 24 + SX, by, 1, cyclePal(t, 8), 'left');
      by -= 12;
    }
    if (car.wrongWay > 1.2 && !car.finished && blink(t, 2.5)) headline(ctx, 'WRONG WAY!', W / 2, H / 2 + 34, 2, PAL.red);

    // ------------------------------------------------------------ lap split
    if (this.lapSplit) {
      const ls = this.lapSplit;
      if (ls.t < 3.5 && (ls.t > 0.6 || blink(t, 8))) {
        const y = demo ? 20 : 66;
        headline(ctx, `LAP ${ls.text}`, W / 2, y, 1, PAL.chrome);
        if (ls.best && blink(t, 3)) headline(ctx, 'BEST LAP!', W / 2, y + 11, 1, PAL.lime);
      }
    }

    // ------------------------------------------------------------ messages
    for (const m of this.msgs) this.drawMsg(ctx, W, H, m);
  }

  private drawMsg(ctx: Ctx, W: number, H: number, m: Msg): void {
    const t = m.t;
    const cy = H * 0.36;
    switch (m.kind) {
      case 'count': {
        const k = clamp(t / 0.18, 0, 1);
        const sc = Math.round(14 - 5 * k);
        const pal = m.text === '3' ? PAL.fire : m.text === '2' ? PAL.gold : PAL.ice;
        drawText(ctx, m.text, W / 2, cy - sc * 4, { scale: sc, gradient: pal, outline: '#10061e', shadow: 'rgba(0,0,0,0.6)' }, 'center');
        break;
      }
      case 'go': {
        const k = clamp(t / 0.15, 0, 1);
        const sc = Math.round(14 - 5 * k);
        const sh = t < 0.6 ? Math.round((Math.random() - 0.5) * 6) : 0;
        if (t < m.dur - 0.3 || blink(t, 8)) drawText(ctx, m.text, W / 2 + sh, cy - sc * 4 + sh, { scale: sc, gradient: cyclePal(t, 10), outline: '#10061e', shadow: 'rgba(0,0,0,0.6)' }, 'center');
        break;
      }
      case 'checkpoint': {
        // letters fly in one by one
        const s = m.text;
        const sc = 3;
        const adv = 8 * sc;
        const total = s.length * adv;
        const x0 = W / 2 - total / 2;
        const pal = cyclePal(t, 8);
        for (let i = 0; i < s.length; i++) {
          const lt = t - i * 0.035;
          if (lt < 0) continue;
          const k = clamp(lt / 0.18, 0, 1);
          const dx = (1 - k) * (W * 0.6);
          const bounce = Math.sin(Math.min(1, lt / 0.35) * Math.PI) * -6;
          drawText(ctx, s[i], x0 + i * adv + dx, cy - 30 + bounce, { scale: sc, gradient: pal, outline: '#10061e', shadow: 'rgba(0,0,0,0.6)' });
        }
        if (m.sub && t > 0.45 && blink(t, 4, 0.8)) headline(ctx, m.sub, W / 2, cy + 2, 2, PAL.ice);
        break;
      }
      case 'final': {
        const k = clamp(t / 0.25, 0, 1);
        const x = W / 2 + (1 - k) * W;
        if (t < 0.25 || blink(t, 4, 0.8)) headline(ctx, m.text, x, cy - 20, 4, PAL.fire);
        if (m.sub) headline(ctx, m.sub, x, cy + 18, 1, PAL.chrome);
        break;
      }
      case 'hurry':
        if (blink(t, 4)) headline(ctx, m.text, W / 2, cy + 40, 2, PAL.red);
        break;
      case 'goal': {
        const k = clamp(t / 0.3, 0, 1);
        const sc = Math.round(10 - 4 * k);
        headline(ctx, m.text, W / 2, cy - 40 - sc * 2, sc, cyclePal(t, 6));
        if (m.sub && t > 0.4) headline(ctx, m.sub, W / 2, cy + 20, 2, PAL.gold);
        break;
      }
      case 'timeup': {
        const k = clamp(t / 0.3, 0, 1);
        const sc = Math.round(8 - 3 * k);
        headline(ctx, m.text, W / 2, cy - 30, sc, PAL.red);
        break;
      }
      case 'launch':
        if (blink(t, 6, 0.7)) headline(ctx, m.text, W / 2, cy + 50, 2, m.text.includes('WHEEL') ? PAL.red : PAL.lime);
        break;
      case 'lap':
      case 'info':
        headline(ctx, m.text, W / 2, cy + 60, 1, PAL.chrome);
        if (m.sub) headline(ctx, m.sub, W / 2, cy + 72, 1, PAL.gold);
        break;
    }
  }

  private drawMap(ctx: Ctx, x0: number, y0: number, race: Race, me: RaceCar): void {
    const w = this.mapW;
    const h = this.mapH;
    const cx = x0 + w / 2;
    const cy = y0 + h / 2;
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.lineJoin = 'round';
    // outline
    ctx.beginPath();
    this.map.forEach((p, i) => (i ? ctx.lineTo(cx + p.x, cy + p.y) : ctx.moveTo(cx + p.x, cy + p.y)));
    ctx.closePath();
    ctx.strokeStyle = 'rgba(0,0,30,0.8)';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = '#e8f4ff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.globalAlpha = 1;
    // start line
    const tr = race.track;
    const sp = this.mapPoint(tr.px[0], tr.pz[0]);
    ctx.fillStyle = '#ff3060';
    ctx.fillRect(Math.round(cx + sp.x) - 2, Math.round(cy + sp.y) - 2, 4, 4);
    // cars
    for (const c of race.cars) {
      if (c === me) continue;
      const q = this.mapPoint(c.phys.x, c.phys.z);
      if (c === race.rival) {
        ctx.fillStyle = '#000';
        ctx.fillRect(Math.round(cx + q.x) - 3, Math.round(cy + q.y) - 3, 6, 6);
        ctx.fillStyle = blink(this.time, 3) ? '#ff5cc8' : '#ffffff';
        ctx.fillRect(Math.round(cx + q.x) - 2, Math.round(cy + q.y) - 2, 4, 4);
        continue;
      }
      ctx.fillStyle = '#000';
      ctx.fillRect(Math.round(cx + q.x) - 2, Math.round(cy + q.y) - 2, 4, 4);
      ctx.fillStyle = c.place < me.place ? '#ff4040' : '#40a0ff';
      ctx.fillRect(Math.round(cx + q.x) - 1, Math.round(cy + q.y) - 1, 2, 2);
    }
    const q = this.mapPoint(me.phys.x, me.phys.z);
    ctx.fillStyle = '#000';
    ctx.fillRect(Math.round(cx + q.x) - 3, Math.round(cy + q.y) - 3, 6, 6);
    ctx.fillStyle = blink(this.time, 4) ? '#ffff40' : '#ffffff';
    ctx.fillRect(Math.round(cx + q.x) - 2, Math.round(cy + q.y) - 2, 4, 4);
    ctx.restore();
  }

  private drawGauges(ctx: Ctx, W: number, H: number, car: RaceCar, manual: boolean): void {
    const p = car.phys;
    const cx = W - 76;
    const cy = H - 54;
    const R = 50;
    const segs = 22;
    const a0 = Math.PI * 0.85;
    const a1 = Math.PI * 2.15;
    const frac = clamp(p.rpmFrac, 0, 1.05);
    const lim = p.limiter && blink(this.time, 12);
    // backing
    ctx.fillStyle = 'rgba(8,4,30,0.72)';
    ctx.beginPath();
    ctx.arc(cx, cy, R + 6, a0 - 0.08, a1 + 0.08);
    ctx.arc(cx, cy, R - 16, a1 + 0.08, a0 - 0.08, true);
    ctx.closePath();
    ctx.fill();
    for (let i = 0; i < segs; i++) {
      const f = i / segs;
      const aa = a0 + (a1 - a0) * f + 0.012;
      const ab = a0 + (a1 - a0) * ((i + 1) / segs) - 0.012;
      const on = f < frac;
      let col = f < 0.55 ? '#30e860' : f < 0.75 ? '#c8f030' : f < 0.88 ? '#ffc020' : '#ff3030';
      if (lim) col = '#ffffff';
      const r1 = R - 10 + (f > 0.88 ? -2 : 0);
      ctx.fillStyle = on ? col : 'rgba(80,70,120,0.55)';
      ctx.beginPath();
      ctx.arc(cx, cy, R + 2, aa, ab);
      ctx.arc(cx, cy, r1, ab, aa, true);
      ctx.closePath();
      ctx.fill();
    }
    // gear
    const fwd = p.forwardSpeed;
    const gearTxt = fwd < -0.5 ? 'R' : `${p.gear}`;
    drawText(ctx, gearTxt, cx, cy - 22, { scale: 3, gradient: manual ? PAL.pink : PAL.ice, outline: '#000' }, 'center');
    label(ctx, manual ? 'MT' : 'AT', cx, cy - 34, manual ? '#ff9be0' : '#8ff0ff', 'center');
    label(ctx, 'RPM', cx - R + 2, cy + 4, '#c8c0ff');
    // speed
    const kmh = Math.round(p.kmh);
    drawSevenSeg(ctx, String(kmh).padStart(3, ' '), cx + 26, cy + 9, { w: 16, h: 28, t: 4, on: '#ffe020', off: 'rgba(60,40,0,0.35)', outline: '#120400', slant: 3 }, 'right');
    drawText(ctx, 'KM/H', cx + 30, cy + 29, { scale: 1, color: '#ffe020', outline: '#000' });
  }
}
