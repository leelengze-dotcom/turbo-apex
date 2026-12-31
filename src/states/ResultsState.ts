import type { Game, State } from '../core/Game';
import { formatRaceTime, ordinal } from '../core/math';
import { addScore, getScores, qualifyingRank, setBestLap } from '../core/Storage';
import { PAL } from '../render/PixelFont';
import { trackById } from '../track/tracks';
import { blink, cyclePal, headline, label, panel, retroSunset } from '../ui/draw';
import { carById } from '../vehicles/CarSpecs';
import type { RaceResult } from './RaceState';

type Phase = 'results' | 'entry' | 'ranking';
const CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.!★ ';

/** Finishing order, initials entry for the rankings, then the board. */
export class ResultsState implements State {
  readonly name = 'results';
  private phase: Phase = 'results';
  private t = 0;
  private qualifies: number;
  private letters = [0, 0, 0];
  private cursor = 0;
  private entryTimer = 30;
  private newRank = -1;
  private confetti: { x: number; y: number; vx: number; vy: number; c: string }[] = [];

  constructor(
    private game: Game,
    private res: RaceResult,
  ) {
    // online races are friendly matches: they do not enter the cabinet's ranking
    this.qualifies = res.online ? -1 : qualifyingRank(res.trackId, Math.round(res.total * 1000));
    const spec = carById(res.carId);
    game.showroom.show(spec, spec.paints[res.paint] ?? spec.paints[0], 7, false);
    const cols = ['#ff3060', '#ffd21f', '#40e0ff', '#b8ff5a', '#ff9be0', '#ffffff'];
    if (res.place === 1)
      for (let i = 0; i < 120; i++) this.confetti.push({ x: Math.random() * 700, y: -Math.random() * 400, vx: (Math.random() - 0.5) * 30, vy: 40 + Math.random() * 60, c: cols[i % cols.length] });
  }

  enter(): void {
    const g = this.game;
    g.renderer.onResize = () => g.showroom.setAspect(g.renderer.aspect);
    g.showroom.frame(-0.45, 10.5, 2.4);
    g.playMusic('results');
    if (this.res.recordLap) setTimeout(() => g.announcer.say('record', 1, 0), 2500);
  }

  exit(): void {
    this.game.showroom.unframe();
  }

  update(dt: number): void {
    const g = this.game;
    const inp = g.input;
    const a = g.audio;
    this.t += dt;
    g.showroom.update(dt);
    for (const c of this.confetti) {
      c.x += c.vx * dt + Math.sin(this.t * 3 + c.y * 0.05) * 0.5;
      c.y += c.vy * dt;
      if (c.y > 400) c.y -= 420;
    }
    const ok = inp.pressed('start') || inp.pressed('confirm');
    if (this.phase === 'results') {
      if (this.t > 9 || (this.t > 1.5 && ok)) {
        if (this.res.online) {
          // rematch: back to the online selection while the rival is still here
          const net = g.net;
          if (net?.connected && net.peer) g.setState(g.states.select(true));
          else g.setState(g.states.lobby(net?.connected ? 'RIVAL LEFT' : undefined));
          return;
        }
        if (this.qualifies >= 0) {
          this.phase = 'entry';
          this.t = 0;
          g.announcer.say('enterName', 1, 0);
          g.showroom.frame(0, 10.5, 2.4);
        } else this.toRanking();
      }
    } else if (this.phase === 'entry') {
      this.entryTimer -= dt;
      const n = CHARSET.length;
      if (inp.repeat('up')) {
        this.letters[this.cursor] = (this.letters[this.cursor] + 1) % n;
        a?.cursor();
      }
      if (inp.repeat('down')) {
        this.letters[this.cursor] = (this.letters[this.cursor] + n - 1) % n;
        a?.cursor();
      }
      if (inp.repeat('left') && this.cursor > 0) {
        this.cursor--;
        a?.cursor();
      }
      if (inp.repeat('right') && this.cursor < 2) {
        this.cursor++;
        a?.cursor();
      }
      if (inp.pressed('back') && this.cursor > 0) {
        this.cursor--;
        a?.cancel();
      }
      if (ok) {
        a?.confirm();
        if (this.cursor < 2) this.cursor++;
        else this.commit();
      }
      if (this.entryTimer <= 0) this.commit();
    } else if (this.phase === 'ranking') {
      if (this.t > 8 || (this.t > 1.5 && ok)) g.setState(g.states.gameOver());
    }
  }

  private initials(): string {
    return this.letters.map((i) => CHARSET[i]).join('');
  }

  private commit(): void {
    const name = this.initials().trim() || 'YOU';
    const r = this.res;
    this.newRank = addScore(r.trackId, { name, time: Math.round(r.total * 1000), car: r.carId, best: Math.round(r.best * 1000), date: Date.now() });
    if (r.recordLap) setBestLap(r.trackId, Math.round(r.best * 1000), name);
    this.toRanking();
  }

  private toRanking(): void {
    this.phase = 'ranking';
    this.t = 0;
    if (this.newRank === 0) this.game.announcer.say('record', 1, 0);
  }

  render(): void {
    const g = this.game;
    const r = g.renderer;
    const ctx = r.hud;
    const W = r.lowW;
    const H = r.lowH;
    if (this.phase === 'ranking') {
      r.clearScene(0);
      retroSunset(ctx, W, H, g.time, 120);
      this.drawRanking(ctx, W);
    } else {
      r.renderScene(g.showroom.scene, g.showroom.camera);
      if (this.phase === 'results') this.drawResults(ctx, W, H);
      else this.drawEntry(ctx, W, H);
    }
    for (const c of this.confetti) {
      ctx.fillStyle = c.c;
      ctx.fillRect(Math.round(c.x % W), Math.round(c.y), 3, 2);
    }
  }

  private drawResults(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    const t = this.t;
    const res = this.res;
    const def = trackById(res.trackId);
    const rival = res.standings.find((s) => s.rival);
    const beatRival = !!rival && res.standings.findIndex((s) => s.player) < res.standings.indexOf(rival);
    const win = res.place === 1 || (res.online && beatRival);
    const title = res.online && rival ? (beatRival ? 'YOU BEAT YOUR RIVAL!' : 'YOUR RIVAL WINS!') : win ? 'CONGRATULATIONS!' : 'RACE RESULTS';
    headline(ctx, title, W / 2, 10, 2, win ? cyclePal(t, 6) : PAL.gold);
    label(ctx, def.name, W / 2, 30, '#8ff0ff', 'center');
    const pw = 236;
    const px = W - pw - 12;
    panel(ctx, px, 44, pw, 14 + res.standings.length * 16, 'rgba(10,4,40,0.82)', '#ffd21f');
    res.standings.forEach((s, i) => {
      const y = 52 + i * 16;
      const k = Math.min(1, Math.max(0, t * 5 - i * 0.4));
      const dx = (1 - k) * 260;
      if (s.player) {
        ctx.fillStyle = blink(t, 3) ? 'rgba(255,60,180,0.45)' : 'rgba(255,60,180,0.25)';
        ctx.fillRect(px + 4 + dx, y - 3, pw - 8, 14);
      } else if (s.rival) {
        ctx.fillStyle = 'rgba(60,160,255,0.3)';
        ctx.fillRect(px + 4 + dx, y - 3, pw - 8, 14);
      }
      const pal = i === 0 ? PAL.gold : i === 1 ? PAL.chrome : i === 2 ? PAL.fire : PAL.ice;
      headline(ctx, ordinal(i + 1), px + 10 + dx, y, 1, pal, 'left');
      label(ctx, s.player ? 'YOU' : s.name, px + 50 + dx, y, s.player ? '#ffff40' : s.rival ? '#8ff0ff' : '#ffffff');
      label(ctx, s.finished ? formatRaceTime(s.time * 1000) : '--\'--"--', px + pw - 8 + dx, y, s.finished ? '#ffffff' : '#7a78a8', 'right');
    });
    const by = 52 + res.standings.length * 16 + 18;
    panel(ctx, px, by, pw, 74, 'rgba(10,4,40,0.82)', '#40e0ff');
    label(ctx, 'TOTAL TIME', px + 10, by + 8, '#8ff0ff');
    headline(ctx, formatRaceTime(res.total * 1000), px + pw - 10, by + 6, 1, PAL.gold, 'right');
    res.laps.forEach((lt, i) => {
      label(ctx, `LAP ${i + 1}`, px + 10, by + 24 + i * 11, '#c8c8f0');
      const best = Math.abs(lt - res.best) < 1e-6;
      label(ctx, formatRaceTime(lt * 1000), px + pw - 10, by + 24 + i * 11, best ? '#b8ff5a' : '#ffffff', 'right');
    });
    if (res.recordLap && blink(t, 3)) headline(ctx, 'NEW LAP RECORD!', px + pw / 2, by + 80, 1, PAL.lime);
    headline(ctx, ordinal(res.place), 20, H - 110, 6, win ? cyclePal(t, 5) : PAL.fire, 'left');
    label(ctx, 'PLACE', 24, H - 56, '#ffffff');
    if (this.qualifies >= 0 && blink(t, 2)) headline(ctx, `RANK IN! ${ordinal(this.qualifies + 1)}`, 20, H - 40, 1, PAL.lime, 'left');
  }

  private drawEntry(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    const t = this.t;
    ctx.fillStyle = 'rgba(8,2,30,0.55)';
    ctx.fillRect(0, 0, W, H);
    headline(ctx, 'ENTER YOUR INITIALS', W / 2, 30, 2, cyclePal(t, 3));
    label(ctx, `YOU RANKED ${ordinal(this.qualifies + 1)}!  ${formatRaceTime(this.res.total * 1000)}`, W / 2, 56, '#ffffff', 'center');
    const cx = W / 2;
    for (let i = 0; i < 3; i++) {
      const x = cx - 84 + i * 56;
      const sel = i === this.cursor;
      panel(ctx, x, 150, 48, 60, sel ? 'rgba(60,20,120,0.92)' : 'rgba(14,8,44,0.85)', sel ? (blink(t, 4) ? '#ffff40' : '#ff5cc8') : '#4a4888');
      const ch = CHARSET[this.letters[i]];
      headline(ctx, ch === ' ' ? '_' : ch, x + 24, 160, 5, sel ? PAL.gold : PAL.chrome);
      if (sel) {
        label(ctx, '▲', x + 24, 136, '#ffffff', 'center');
        label(ctx, '▼', x + 24, 216, '#ffffff', 'center');
      }
    }
    label(ctx, '▲▼ LETTER  ◀▶ MOVE  ENTER NEXT', W / 2, 250, '#8ff0ff', 'center');
    const sec = Math.max(0, Math.ceil(this.entryTimer));
    headline(ctx, `${sec}`.padStart(2, '0'), W / 2, 270, 2, sec <= 5 ? PAL.red : PAL.gold);
  }

  private drawRanking(ctx: CanvasRenderingContext2D, W: number): void {
    const t = this.t;
    const def = trackById(this.res.trackId);
    headline(ctx, 'BEST RACERS', W / 2, 14, 3, cyclePal(t, 3));
    headline(ctx, def.name, W / 2, 44, 1, PAL.gold);
    const scores = getScores(def.id);
    const x0 = W / 2 - 170;
    panel(ctx, x0 - 8, 58, 356, 12 + scores.length * 20, 'rgba(10,4,40,0.78)', '#ff5cc8');
    scores.forEach((s, i) => {
      const y = 66 + i * 20;
      const mine = i === this.newRank;
      if (mine && !blink(t, 3, 0.7)) return;
      const pal = mine ? cyclePal(t, 6) : i === 0 ? PAL.gold : i === 1 ? PAL.chrome : i === 2 ? PAL.fire : PAL.ice;
      headline(ctx, `${i + 1}`.padStart(2, ' '), x0 + 16, y, 1, pal, 'right');
      headline(ctx, s.name.padEnd(3, ' '), x0 + 40, y, 2, pal, 'left');
      label(ctx, formatRaceTime(s.time), x0 + 200, y + 4, '#ffffff', 'right');
      label(ctx, carById(s.car).name, x0 + 214, y + 4, '#9a98c8');
    });
  }
}
