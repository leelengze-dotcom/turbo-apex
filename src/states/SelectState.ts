import type { Game, State } from '../core/Game';
import { clamp, formatRaceTime } from '../core/math';
import { getBestLap, getScores } from '../core/Storage';
import { PAL } from '../render/PixelFont';
import { Track } from '../track/Track';
import { TRACKS } from '../track/tracks';
import { blink, cyclePal, headline, label, panel, retroSunset, slantBar, statBar, stars } from '../ui/draw';
import type { NetMsg, PeerSetup } from '../net/Net';
import { CARS } from '../vehicles/CarSpecs';

type Step = 'mode' | 'course' | 'car' | 'gear';
const STEP_TIME = 25;
const DIFF_LABEL = ['', 'BEGINNER', 'INTERMEDIATE', 'EXPERT'];

/** Course -> machine -> transmission selection, each with an arcade timer. */
export class SelectState implements State {
  readonly name = 'select';
  private step: Step = 'course';
  private t = 0;
  private timer = STEP_TIME;
  private course = 0;
  private car = 0;
  private paint = 0;
  private manual = false;
  private outlines: { x: number; y: number; h: number }[][] = [];
  private lengths: number[] = [];
  private confirmT = -1;
  private slide = 0;
  private online = false;
  /** Mode step: false = 1 player, true = online VS. */
  private vs = false;
  /** Online: this player has confirmed everything and waits for the other. */
  private waiting = false;
  private rivalSetup: PeerSetup | null = null;

  constructor(
    private game: Game,
    online = false,
  ) {
    this.online = online && !!game.net?.connected;
    if (!this.online) this.step = 'mode';
    const s = game.session;
    this.course = Math.max(0, TRACKS.findIndex((t) => t.id === s.trackId));
    this.car = Math.max(0, CARS.findIndex((c) => c.id === s.carId));
    this.paint = s.paint;
    this.manual = s.manual;
    // course outlines for the cards
    for (const def of TRACKS) {
      const tr = new Track(def);
      const sx = tr.maxX - tr.minX;
      const sz = tr.maxZ - tr.minZ;
      const sc = Math.min(120 / sx, 70 / sz);
      const cx = (tr.maxX + tr.minX) / 2;
      const cz = (tr.maxZ + tr.minZ) / 2;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < tr.n; i++) {
        minY = Math.min(minY, tr.py[i]);
        maxY = Math.max(maxY, tr.py[i]);
      }
      const pts: { x: number; y: number; h: number }[] = [];
      for (let i = 0; i < tr.n; i += 3) pts.push({ x: -(tr.px[i] - cx) * sc, y: -(tr.pz[i] - cz) * sc, h: (tr.py[i] - minY) / Math.max(1, maxY - minY) });
      this.outlines.push(pts);
      this.lengths.push(tr.length);
    }
  }

  enter(): void {
    const g = this.game;
    g.renderer.onResize = () => g.showroom.setAspect(g.renderer.aspect);
    if (g.music?.current !== 'select') g.playMusic('select');
    if (this.step === 'course') setTimeout(() => g.state === this && g.announcer.say('chooseCourse', 1, 0), 1200);
  }

  private get isGuest(): boolean {
    return this.online && this.game.net?.role === 'guest';
  }

  private send(m: NetMsg): void {
    if (this.online) this.game.net?.send(m);
  }

  /** Online messages: course choice from the host, readiness, the start signal, departures. */
  private pollNet(): boolean {
    const g = this.game;
    if (!this.online) return false;
    for (const m of g.net?.drain() ?? []) {
      if (m.k === 'peer-left' || m.k === 'closed') {
        g.setState(g.states.lobby('RIVAL LEFT'));
        return true;
      }
      if (m.k === 'cursor' && this.isGuest && this.step === 'course') {
        if (m.i !== this.course) {
          this.course = m.i;
          this.slide = 0.6;
          g.audio?.cursor();
        }
      } else if (m.k === 'course' && this.isGuest) {
        this.course = m.i;
        if (this.step === 'course') {
          g.audio?.confirm();
          this.setStep('car');
        }
      } else if (m.k === 'ready' && !this.isGuest) this.rivalSetup = m.setup;
      else if (m.k === 'go' && this.isGuest) {
        g.match = m;
        this.launch();
        return true;
      }
    }
    // host: both ready -> agree on the race and go
    if (!this.isGuest && this.waiting && this.rivalSetup) {
      const me: PeerSetup = { car: CARS[this.car].id, paint: this.paint % 5, manual: this.manual };
      const go: Extract<NetMsg, { k: 'go' }> = {
        k: 'go',
        track: TRACKS[this.course].id,
        seed: (Math.random() * 0xffff) | 0,
        host: me,
        guest: this.rivalSetup,
        difficulty: g.settings.difficulty,
      };
      this.send(go);
      g.match = go;
      this.launch();
      return true;
    }
    return false;
  }

  exit(): void {
    this.game.showroom.unframe();
  }

  private setStep(s: Step): void {
    this.step = s;
    this.t = 0;
    this.timer = STEP_TIME;
    this.slide = 1;
    const g = this.game;
    if (s === 'car') {
      g.showroom.frame(0.42);
      const spec = CARS[this.car];
      g.showroom.show(spec, spec.paints[this.paint % spec.paints.length], 7);
      g.announcer.say('chooseCar', 1, 0);
    } else if (s === 'gear') {
      g.showroom.frame(0, 10.5, 2.0);
      g.announcer.say('chooseGear', 1, 0);
    } else g.showroom.unframe();
  }

  update(dt: number): void {
    const g = this.game;
    const inp = g.input;
    const a = g.audio;
    this.t += dt;
    this.slide = Math.max(0, this.slide - dt * 4);
    g.showroom.update(dt);
    if (this.pollNet()) return;
    if (this.waiting) return;
    if (this.confirmT >= 0) {
      this.confirmT += dt;
      if (this.confirmT > 0.9) this.launch();
      return;
    }
    const prevSec = Math.ceil(this.timer);
    // the guest waits for the host's course choice: no clock, no input
    if (this.isGuest && this.step === 'course') return;
    this.timer -= dt;
    if (Math.ceil(this.timer) !== prevSec && this.timer <= 5 && this.timer > 0) a?.tick();
    const ok = inp.pressed('start') || inp.pressed('confirm') || this.timer <= 0;
    switch (this.step) {
      case 'mode':
        if (inp.repeat('left') || inp.repeat('right') || inp.repeat('up') || inp.repeat('down')) {
          this.vs = !this.vs;
          a?.cursor();
        }
        if (ok) {
          a?.confirm();
          if (this.vs) {
            g.setState(g.states.lobby());
            return;
          }
          this.setStep('course');
          g.announcer.say('chooseCourse', 1, 0);
        } else if (inp.pressed('back')) {
          a?.cancel();
          g.setState(g.states.attract('title'));
        }
        break;
      case 'course':
        if (inp.repeat('left')) this.course = (this.course + TRACKS.length - 1) % TRACKS.length;
        if (inp.repeat('right')) this.course = (this.course + 1) % TRACKS.length;
        if (inp.repeat('left') || inp.repeat('right')) {
          a?.cursor();
          this.slide = 0.6;
          this.send({ k: 'cursor', i: this.course });
        }
        if (ok) {
          a?.confirm();
          g.announcer.say(TRACKS[this.course].id as 'sunshine', 1, 0);
          this.send({ k: 'course', i: this.course });
          this.setStep('car');
        } else if (inp.pressed('back') && !this.online) {
          a?.cancel();
          this.setStep('mode');
        }
        break;
      case 'car': {
        let changed = false;
        if (inp.repeat('left')) {
          this.car = (this.car + CARS.length - 1) % CARS.length;
          changed = true;
        }
        if (inp.repeat('right')) {
          this.car = (this.car + 1) % CARS.length;
          changed = true;
        }
        if (inp.repeat('up')) {
          this.paint = (this.paint + 4) % 5;
          changed = true;
        }
        if (inp.repeat('down')) {
          this.paint = (this.paint + 1) % 5;
          changed = true;
        }
        if (changed) {
          a?.cursor();
          if (inp.repeat('left') || inp.repeat('right')) a?.whoosh();
          const spec = CARS[this.car];
          g.showroom.show(spec, spec.paints[this.paint % spec.paints.length], 7);
        }
        if (ok) {
          a?.confirm();
          this.setStep('gear');
        } else if (inp.pressed('back') && !this.online) {
          a?.cancel();
          this.setStep('course');
        }
        break;
      }
      case 'gear':
        if (inp.repeat('left') || inp.repeat('right') || inp.repeat('up') || inp.repeat('down')) {
          this.manual = !this.manual;
          a?.cursor();
        }
        if (ok) {
          a?.confirm();
          g.announcer.say('ready', 1, 0);
          this.confirmT = 0;
        } else if (inp.pressed('back')) {
          a?.cancel();
          this.setStep('car');
        }
        break;
    }
  }

  private launch(): void {
    const g = this.game;
    if (this.online && this.confirmT >= 0 && !this.waiting) {
      // confirmed: tell the other player and wait for the start signal
      this.waiting = true;
      this.send({ k: 'ready', setup: { car: CARS[this.car].id, paint: this.paint % 5, manual: this.manual } });
      return;
    }
    const trackId = this.online && g.match ? g.match.track : TRACKS[this.course].id;
    if (!this.online) g.match = null;
    g.session = { trackId, carId: CARS[this.car].id, paint: this.paint % 5, manual: this.manual };
    g.setState(g.states.loading(trackId, (w) => g.states.race(w)));
  }

  render(): void {
    const g = this.game;
    const r = g.renderer;
    const ctx = r.hud;
    const W = r.lowW;
    const H = r.lowH;
    if (this.step === 'mode') {
      r.clearScene(0);
      retroSunset(ctx, W, H, g.time, 150);
      this.drawMode(ctx, W, H);
    } else if (this.step === 'course') {
      r.clearScene(0);
      retroSunset(ctx, W, H, g.time, 150);
      this.drawCourse(ctx, W, H);
    } else {
      r.renderScene(g.showroom.scene, g.showroom.camera);
      if (this.step === 'car') this.drawCar(ctx, W, H);
      else this.drawGear(ctx, W, H);
    }
    // header + timer
    const title = this.step === 'mode' ? 'SELECT MODE' : this.step === 'course' ? 'SELECT COURSE' : this.step === 'car' ? 'SELECT MACHINE' : 'TRANSMISSION';
    slantBar(ctx, -12, 8, 250, 26, 'rgba(10,4,40,0.85)', 12);
    slantBar(ctx, -12, 34, 250, 2, '#ff5cc8', 12);
    headline(ctx, title, 12, 13, 2, PAL.gold, 'left');
    const sec = Math.max(0, Math.ceil(this.timer));
    const clock = !this.waiting && !(this.isGuest && this.step === 'course');
    if (clock) {
      label(ctx, 'TIME', W - 52, 8, '#8ff0ff', 'center');
      headline(ctx, `${sec}`.padStart(2, '0'), W - 52, 18, 3, sec <= 5 ? PAL.red : PAL.gold);
    }
    if (this.online) {
      const net = g.net;
      label(ctx, `ONLINE VS  ROOM ${net?.code ?? ''}  ${net?.role === 'host' ? 'HOST' : 'GUEST'}`, W / 2, H - 16, '#ff9be0', 'center');
    }
    if (this.waiting) {
      const pw = 280;
      panel(ctx, (W - pw) / 2, H / 2 - 30, pw, 50, 'rgba(10,4,40,0.9)', '#ff5cc8');
      if (blink(g.time, 1.5, 0.7)) headline(ctx, 'WAITING FOR RIVAL', W / 2, H / 2 - 18, 2, PAL.pink);
      label(ctx, 'THE RACE STARTS WHEN BOTH ARE READY', W / 2, H / 2 + 4, '#ffffff', 'center');
    }
  }

  private drawMode(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    const t = this.game.time;
    const opts: [boolean, string, string[], string[]][] = [
      [false, '1 PLAYER', ['ARCADE RACE', 'BEAT THE CLOCK', 'VS 7 RIVALS'], PAL.gold],
      [true, 'ONLINE VS', ['RACE A FRIEND', 'ON ANOTHER', 'COMPUTER'], PAL.pink],
    ];
    const bw = 210;
    const gap = 16;
    const x0 = W / 2 - bw - gap / 2;
    opts.forEach(([vs, name, lines, pal], i) => {
      const sel = vs === this.vs;
      const x = x0 + i * (bw + gap);
      const y = sel ? 92 : 100;
      panel(ctx, x, y, bw, 150, sel ? 'rgba(30,10,80,0.92)' : 'rgba(14,8,44,0.8)', sel ? (blink(t, 4) ? '#ffff40' : '#ff5cc8') : '#4a4888');
      headline(ctx, name, x + bw / 2, y + 14, 2, sel ? pal : ['#6a68a0']);
      // little emblem: one car, or two cars linked
      const cx = x + bw / 2;
      const cy = y + 60;
      const car = (px: number, col: string) => {
        ctx.fillStyle = '#000';
        ctx.fillRect(px - 15, cy - 7, 30, 15);
        ctx.fillStyle = col;
        ctx.fillRect(px - 13, cy - 5, 26, 8);
        ctx.fillRect(px - 7, cy - 9, 14, 5);
        ctx.fillStyle = '#111';
        ctx.fillRect(px - 10, cy + 3, 6, 4);
        ctx.fillRect(px + 4, cy + 3, 6, 4);
      };
      if (!vs) car(cx, sel ? '#ff3060' : '#5a5a7a');
      else {
        car(cx - 34, sel ? '#ff3060' : '#5a5a7a');
        car(cx + 34, sel ? '#30a0ff' : '#5a5a7a');
        if (sel && blink(t, 2)) label(ctx, '·VS·', cx, cy - 4, '#ffff40', 'center');
      }
      lines.forEach((l, k) => label(ctx, l, cx, y + 86 + k * 14, sel ? '#ffffff' : '#7a78a8', 'center'));
    });
    if (blink(t, 1.5, 0.7)) label(ctx, '◀ ▶ CHOOSE   ENTER DECIDE', W / 2, H - 46, '#8ff0ff', 'center');
  }

  private drawCourse(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    const t = this.game.time;
    const cw = Math.min(160, (W - 40) / 3 - 8);
    const gap = 10;
    const total = TRACKS.length * cw + (TRACKS.length - 1) * gap;
    const x0 = (W - total) / 2;
    TRACKS.forEach((def, i) => {
      const sel = i === this.course;
      const x = x0 + i * (cw + gap);
      const y = sel ? 60 : 70;
      const h = 200;
      const edge = sel ? (blink(t, 4) ? '#ffff40' : '#ff5cc8') : '#4a4888';
      panel(ctx, x, y, cw, h, sel ? 'rgba(30,10,80,0.92)' : 'rgba(14,8,44,0.8)', edge);
      // course map
      const pts = this.outlines[i];
      const mcx = x + cw / 2;
      const mcy = y + 58;
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#000';
      ctx.beginPath();
      pts.forEach((p, k) => (k ? ctx.lineTo(mcx + p.x, mcy + p.y) : ctx.moveTo(mcx + p.x, mcy + p.y)));
      ctx.closePath();
      ctx.stroke();
      for (let k = 0; k < pts.length; k++) {
        const p = pts[k];
        const q = pts[(k + 1) % pts.length];
        ctx.strokeStyle = def.theme.night ? `hsl(${260 - p.h * 80},90%,${55 + p.h * 20}%)` : `hsl(${50 - p.h * 50},95%,${55 + p.h * 15}%)`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(mcx + p.x, mcy + p.y);
        ctx.lineTo(mcx + q.x, mcy + q.y);
        ctx.stroke();
      }
      // start marker + running dot
      const p0 = pts[0];
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(Math.round(mcx + p0.x) - 2, Math.round(mcy + p0.y) - 2, 4, 4);
      if (sel) {
        const dot = pts[Math.floor((t * 40) % pts.length)];
        ctx.fillStyle = blink(t, 8) ? '#ff3030' : '#ffff40';
        ctx.fillRect(Math.round(mcx + dot.x) - 2, Math.round(mcy + dot.y) - 2, 5, 5);
      }
      const ty = y + 104;
      const nm = def.name.split(' ');
      headline(ctx, nm[0], x + cw / 2, ty, 1, sel ? PAL.gold : PAL.chrome);
      headline(ctx, nm.slice(1).join(' '), x + cw / 2, ty + 11, 1, sel ? PAL.gold : PAL.chrome);
      stars(ctx, x + cw / 2 - 13, ty + 26, def.difficulty, 3);
      label(ctx, DIFF_LABEL[def.difficulty], x + cw / 2, ty + 38, def.difficulty === 1 ? '#b8ff5a' : def.difficulty === 2 ? '#ffd21f' : '#ff5050', 'center');
      label(ctx, `${(this.lengths[i] / 1000).toFixed(2)}KM  ${def.laps} LAPS`, x + cw / 2, ty + 52, '#c8c8f0', 'center');
      label(ctx, def.theme.night ? 'NIGHT' : 'DAY', x + cw / 2, ty + 64, def.theme.night ? '#9a8aff' : '#fff36b', 'center');
      const best = getScores(def.id)[0];
      label(ctx, 'BEST', x + 8, ty + 80, '#8ff0ff');
      if (best) label(ctx, formatRaceTime(best.time), x + cw - 8, ty + 80, '#ffffff', 'right');
    });
    const def = TRACKS[this.course];
    const blurb = def.blurb ?? '';
    if (blurb) label(ctx, blurb, W / 2, 282, '#ffffff', 'center');
    const rec = getBestLap(def.id);
    if (rec) label(ctx, `LAP RECORD ${formatRaceTime(rec.time)}`, W / 2, 296, '#ffd21f', 'center');
    if (this.isGuest) {
      if (blink(t, 1.5, 0.7)) label(ctx, 'YOUR RIVAL IS CHOOSING THE COURSE...', W / 2, H - 46, '#ff9be0', 'center');
    } else if (blink(t, 1.5, 0.7)) label(ctx, '◀ ▶ CHOOSE   ENTER DECIDE', W / 2, H - 46, '#8ff0ff', 'center');
  }

  private drawCar(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    const t = this.game.time;
    const spec = CARS[this.car];
    const pw = 200;
    const px = 10 - this.slide * 220;
    panel(ctx, px, 46, pw, 268, 'rgba(10,4,40,0.82)', '#40e0ff');
    headline(ctx, spec.name, px + 10, 54, 2, PAL.gold, 'left');
    label(ctx, `${spec.kind}`, px + 10, 76, '#ff9be0');
    label(ctx, `ORIGIN: ${spec.origin}`, px + 10, 88, '#8ff0ff');
    const statsRows: [string, number][] = [
      ['SPEED', spec.stats.speed],
      ['ACCEL', spec.stats.accel],
      ['HANDLING', spec.stats.handling],
      ['DRIFT', spec.stats.drift],
    ];
    statsRows.forEach(([k, v], i) => {
      const y = 108 + i * 18;
      label(ctx, k, px + 10, y, '#ffffff');
      statBar(ctx, px + 82, y - 1, 10, v, ['#30e860', '#c8f030', '#ffc020', '#ff5030'], 9, 8);
    });
    // blurb (wrapped)
    const words = spec.blurb.split(' ');
    let line = '';
    let ly = 186;
    for (const w of words) {
      if ((line + ' ' + w).trim().length > 22) {
        label(ctx, line.trim(), px + 10, ly, '#c8c8f0');
        ly += 11;
        line = '';
      }
      line += ' ' + w;
    }
    if (line.trim()) label(ctx, line.trim(), px + 10, ly, '#c8c8f0');
    // top speed / gears
    label(ctx, `TOP ${spec.phys.topSpeed} KM/H  ${spec.phys.gearTop.length} SPEED`, px + 10, 246, '#ffd21f');
    // paint swatches
    label(ctx, 'COLOR', px + 10, 266, '#ffffff');
    spec.paints.forEach((p, i) => {
      const sx = px + 10 + i * 36;
      const sy = 278;
      const sel = i === this.paint % spec.paints.length;
      ctx.fillStyle = sel ? (blink(t, 4) ? '#ffff40' : '#ffffff') : '#000';
      ctx.fillRect(sx - 2, sy - 2, 32, 18);
      ctx.fillStyle = `#${p.body.toString(16).padStart(6, '0')}`;
      ctx.fillRect(sx, sy, 28, 14);
      ctx.fillStyle = `#${p.stripe.toString(16).padStart(6, '0')}`;
      ctx.fillRect(sx, sy + 5, 28, 3);
    });
    label(ctx, spec.paints[this.paint % spec.paints.length].name, px + 10, 300, '#ff9be0');
    // index dots
    CARS.forEach((_, i) => {
      ctx.fillStyle = i === this.car ? '#ffff40' : '#4a4888';
      ctx.fillRect(W / 2 + 60 + i * 12, H - 70, 8, 8);
    });
    if (blink(t, 1.5, 0.7)) label(ctx, '◀▶ MACHINE  ▲▼ COLOR  ENTER OK', W / 2 + 80, H - 46, '#8ff0ff', 'center');
  }

  private drawGear(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    const t = this.game.time;
    const opts: [boolean, string, string[], string[]][] = [
      [false, 'AUTOMATIC', ['EASY TO DRIVE!', 'AUTO SHIFTING', 'FOR BEGINNERS.'], PAL.ice],
      [true, 'MANUAL', ['FOR EXPERTS!', 'SHIFT: O / P', 'QUICKER SHIFTS'], PAL.fire],
    ];
    const bw = 224;
    const gap = 14;
    const x0 = W / 2 - bw - gap / 2;
    opts.forEach(([man, name, lines, pal], i) => {
      const sel = man === this.manual;
      const x = x0 + i * (bw + gap);
      const y = sel ? 190 : 198;
      const flash = this.confirmT >= 0 && sel && blink(this.confirmT, 10);
      panel(ctx, x, y, bw, 120, flash ? 'rgba(255,255,255,0.8)' : sel ? 'rgba(30,10,80,0.92)' : 'rgba(14,8,44,0.8)', sel ? (blink(t, 4) ? '#ffff40' : '#ff5cc8') : '#4a4888');
      headline(ctx, name, x + bw / 2, y + 8, 2, sel ? pal : ['#6a68a0']);
      // shifter graphic
      const gx = x + 30;
      const gy = y + 36;
      ctx.fillStyle = '#000';
      ctx.fillRect(gx - 4, gy - 4, 48, 56);
      ctx.fillStyle = '#2a2a40';
      ctx.fillRect(gx - 2, gy - 2, 44, 52);
      ctx.strokeStyle = '#c8c8e0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (man) {
        // H-pattern
        for (const cx of [gx + 8, gx + 20, gx + 32]) {
          ctx.moveTo(cx, gy + 6);
          ctx.lineTo(cx, gy + 42);
        }
        ctx.moveTo(gx + 8, gy + 24);
        ctx.lineTo(gx + 32, gy + 24);
      } else {
        ctx.moveTo(gx + 20, gy + 6);
        ctx.lineTo(gx + 20, gy + 42);
      }
      ctx.stroke();
      const knobY = gy + 6 + (sel ? (Math.sin(t * 4) * 0.5 + 0.5) * 36 : 18);
      ctx.fillStyle = sel ? '#ff3060' : '#5a5a7a';
      ctx.beginPath();
      ctx.arc(man ? gx + 8 + (sel ? Math.round((Math.sin(t * 2) * 0.5 + 0.5) * 2) * 12 : 12) : gx + 20, knobY, 6, 0, Math.PI * 2);
      ctx.fill();
      if (!man) ['P', 'R', 'N', 'D'].forEach((c, k) => label(ctx, c, gx + 30, gy + 4 + k * 11, '#ffffff'));
      lines.forEach((l, k) => label(ctx, l, x + 80, y + 44 + k * 14, sel ? '#ffffff' : '#7a78a8'));
    });
    if (blink(t, 1.5, 0.7)) label(ctx, '◀ ▶ CHOOSE   ENTER DECIDE', W / 2, H - 46, '#8ff0ff', 'center');
    void clamp;
  }
}
