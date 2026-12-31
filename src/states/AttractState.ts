import type { Game, State } from '../core/Game';
import { formatRaceTime, mulberry32 } from '../core/math';
import { getScores } from '../core/Storage';
import { drawText, PAL } from '../render/PixelFont';
import { Race, type RaceEvent } from '../race/Race';
import { RaceView } from '../race/RaceView';
import { TRACKS } from '../track/tracks';
import { blink, cyclePal, headline, label, panel, retroSunset } from '../ui/draw';
import { drawLogo } from '../ui/Logo';
import { CARS, carById } from '../vehicles/CarSpecs';

type Page = 'title' | 'demo' | 'ranking' | 'howto';
const DURATION: Record<Page, number> = { title: 13, demo: 46, ranking: 13.5, howto: 11 };
const NEXT: Record<Page, Page> = { title: 'demo', demo: 'ranking', ranking: 'howto', howto: 'title' };

let demoCounter = 0;
let titleCar = 0;

export class AttractState implements State {
  readonly name = 'attract';
  private page: Page;
  private t = 0;
  private race: Race | null = null;
  private view: RaceView | null = null;
  private camT = 0;
  private camStep = 0;
  private rnd = mulberry32(Date.now() & 0xffff);

  constructor(
    private game: Game,
    page?: string,
  ) {
    this.page = (['title', 'demo', 'ranking', 'howto'].includes(page ?? '') ? page : 'title') as Page;
  }

  enter(): void {
    const g = this.game;
    g.renderer.onResize = () => {
      g.showroom.setAspect(g.renderer.aspect);
      this.view?.setAspect(g.renderer.aspect);
    };
    this.goto(this.page);
  }

  exit(): void {
    this.endDemo();
    this.game.showroom.unframe();
  }

  autoPause(): void {
    /* attract mode keeps running */
  }

  private goto(p: Page): void {
    const g = this.game;
    if (this.page === 'demo' && p !== 'demo') this.endDemo();
    this.page = p;
    this.t = 0;
    const sound = g.settings.demoSound;
    if (p === 'title') {
      const spec = CARS[titleCar++ % CARS.length];
      g.showroom.unframe(0.1);
      g.showroom.show(spec, spec.paints[(this.rnd() * spec.paints.length) | 0], 7, false);
      if (sound) g.playMusic('title');
      else g.stopMusic();
    } else if (p === 'demo') {
      this.startDemo();
      if (sound && this.race) g.playMusic(this.race.world.def.music);
      else g.stopMusic();
    } else if (sound && g.music?.current !== 'title') g.playMusic('title');
  }

  private startDemo(): void {
    const g = this.game;
    const def = TRACKS[demoCounter++ % TRACKS.length];
    const world = g.world(def.id);
    this.race = new Race(world, { demo: true, difficulty: 1 });
    const focus = this.race.cars[(this.rnd() * 3) | 0];
    this.view = new RaceView(g, this.race, focus, false);
    this.view.setAspect(g.renderer.aspect);
    this.view.cam.setSpecial('tv');
    this.race.startCountdown();
    this.camT = 0;
    this.camStep = 0;
  }

  private endDemo(): void {
    this.view?.dispose();
    this.race?.dispose();
    this.view = null;
    this.race = null;
  }

  update(dt: number): void {
    const g = this.game;
    const inp = g.input;
    this.t += dt;
    if (inp.pressed('service')) {
      g.setState(g.states.service());
      return;
    }
    if (inp.pressed('start')) {
      g.unlockAudio();
      g.audio?.confirm();
      g.announcer.say('welcome', 2, 0);
      g.setState(g.states.select());
      return;
    }
    if (this.t > DURATION[this.page]) this.goto(NEXT[this.page]);

    if (this.page === 'title' || this.page === 'demo') g.showroom.update(dt);
    if (this.page === 'demo' && this.race && this.view) this.updateDemo(dt);
  }

  private updateDemo(dt: number): void {
    const race = this.race!;
    const view = this.view!;
    view.simulate(dt, null);
    const evs: RaceEvent[] = race.events.splice(0);
    const a = this.game.audio;
    const sound = this.game.settings.demoSound;
    for (const e of evs) {
      if (!sound) break;
      if (e.type === 'countdown') a?.beep(false);
      if (e.type === 'go') a?.beep(true);
    }
    // camera direction: alternate broadcast and chase views, follow the leaders
    this.camT += dt;
    const len = this.camStep % 2 === 0 ? 9 : 6;
    if (this.camT > len) {
      this.camT = 0;
      this.camStep++;
      const pool = race.standings().slice(0, 4);
      view.focus = pool[(this.rnd() * pool.length) | 0];
      view.cam.mode = this.camStep % 4 === 1 ? 'chase' : 'near';
      view.cam.setSpecial(this.camStep % 2 === 0 ? 'tv' : 'none');
      view.cam.cut();
      view.carAudio?.stop();
      view.carAudio = null;
    }
    view.present(dt);
    view.ensureAudio(sound);
    view.updateAudio(false, view.focus.input.throttle);
  }

  render(): void {
    const g = this.game;
    const r = g.renderer;
    const ctx = r.hud;
    const W = r.lowW;
    const H = r.lowH;
    const t = this.t;
    const gt = g.time;
    switch (this.page) {
      case 'title': {
        r.renderScene(g.showroom.scene, g.showroom.camera);
        // dark band behind the logo for contrast
        ctx.fillStyle = 'rgba(10,0,40,0.45)';
        ctx.fillRect(0, 14, W, 124);
        drawLogo(ctx, W / 2 - 26, 22, gt, 1);
        label(ctx, 'ARCADE RACING MACHINE', W / 2, 126, '#ff9be0', 'center');
        break;
      }
      case 'demo': {
        if (this.view && this.race) {
          this.view.render();
          const f = this.view.focus;
          this.view.hud.draw(ctx, W, H, this.race, f, { manual: false, showGauges: this.view.cam.special === 'none' });
          // broadcast caption
          if (this.view.cam.special === 'tv') {
            panel(ctx, 10, H - 64, 150, 30, 'rgba(10,6,40,0.8)', '#ffd21f');
            label(ctx, `${f.place}. ${f.spec.name}`, 18, H - 58, '#ffffff');
            label(ctx, `NO.${f.num}  ${Math.round(f.phys.kmh)} KM/H`, 18, H - 46, '#ffd21f');
          }
          headline(ctx, 'DEMO PLAY', W / 2, 52, 1, PAL.chrome);
          label(ctx, this.race.world.def.name, W / 2, 64, '#8ff0ff', 'center');
        }
        break;
      }
      case 'ranking':
        this.drawRanking(ctx, W, H, t);
        break;
      case 'howto':
        this.drawHowTo(ctx, W, H, t);
        break;
    }
    // footer common to all pages
    if (blink(gt, 1.6, 0.6)) headline(ctx, 'PRESS START', W / 2, H - 52, 2, PAL.gold);
    label(ctx, 'PRESS ENTER', W / 2, H - 26, '#ffffff', 'center');
    label(ctx, '©1998 APEX ARCADE WORKS', W / 2, H - 14, '#8a88b8', 'center');
  }

  private drawRanking(ctx: CanvasRenderingContext2D, W: number, H: number, t: number): void {
    this.game.renderer.clearScene(0);
    retroSunset(ctx, W, H, t, 120);
    const ti = Math.min(TRACKS.length - 1, Math.floor(t / (DURATION.ranking / TRACKS.length)));
    const def = TRACKS[ti];
    headline(ctx, 'BEST RACERS', W / 2, 14, 3, cyclePal(t, 3));
    headline(ctx, def.name, W / 2, 44, 1, PAL.gold);
    const scores = getScores(def.id);
    const x0 = W / 2 - 170;
    panel(ctx, x0 - 8, 58, 356, 12 + scores.length * 20, 'rgba(10,4,40,0.78)', '#ff5cc8');
    scores.forEach((s, i) => {
      const y = 66 + i * 20;
      const k = Math.min(1, Math.max(0, (t % (DURATION.ranking / TRACKS.length)) * 4 - i * 0.25));
      const dx = (1 - k) * W;
      const pal = i === 0 ? PAL.gold : i === 1 ? PAL.chrome : i === 2 ? PAL.fire : PAL.ice;
      headline(ctx, `${i + 1}`.padStart(2, ' '), x0 + 16 + dx, y, 1, pal, 'right');
      headline(ctx, s.name.padEnd(3, ' '), x0 + 40 + dx, y, 2, pal, 'left');
      label(ctx, formatRaceTime(s.time), x0 + 200 + dx, y + 4, '#ffffff', 'right');
      label(ctx, carById(s.car).name, x0 + 214 + dx, y + 4, '#9a98c8');
    });
  }

  private drawHowTo(ctx: CanvasRenderingContext2D, W: number, H: number, t: number): void {
    this.game.renderer.clearScene(0);
    retroSunset(ctx, W, H, t, 110);
    headline(ctx, 'HOW TO PLAY', W / 2, 14, 3, PAL.ice);
    const rows: [string, string][] = [
      ['AUTO', 'THE CAR ACCELERATES BY ITSELF'],
      ['SPACE', 'BRAKE / REVERSE'],
      ['A D / ◀▶', 'STEER'],
      ['SHIFT', 'DRIFT (OR TAP BRAKE IN A TURN)'],
      ['O / P', 'GEAR DOWN / UP  (MANUAL)'],
      ['C', 'CHANGE VIEW'],
      ['ENTER', 'START'],
      ['ESC  F', 'PAUSE   FULLSCREEN'],
    ];
    const x0 = W / 2 - 180;
    const top = 44;
    const rowH = 16;
    panel(ctx, x0 - 8, top, 376, 10 + rows.length * rowH + 62, 'rgba(10,4,40,0.8)', '#40e0ff');
    rows.forEach(([k, d], i) => {
      const y = top + 8 + i * rowH;
      // keycap: light top, darker lip; plain dark legend (an outline would blot it)
      ctx.fillStyle = '#e8e8f8';
      ctx.fillRect(x0, y - 3, 84, 12);
      ctx.fillStyle = '#9a9ab8';
      ctx.fillRect(x0, y + 9, 84, 2);
      drawText(ctx, k, x0 + 42, y - 0.5, { scale: 1, color: '#14143a' }, 'center');
      label(ctx, d, x0 + 96, y, '#ffffff');
    });
    const ty = top + 8 + rows.length * rowH + 4;
    const tips = ['PASS CHECKPOINTS TO EXTEND YOUR TIME!', 'TUCK IN BEHIND RIVALS TO SLIPSTREAM!', 'REV WITH W IN THE GREEN AT THE START!'];
    tips.forEach((s, i) => {
      if (blink(t + i * 0.3, 1, 0.85)) label(ctx, `★ ${s}`, x0 + 4, ty + i * 13, i === 0 ? '#fff36b' : i === 1 ? '#8ff0ff' : '#b8ff5a');
    });
    label(ctx, 'PAD: LT BRAKE  B DRIFT  LB RB GEARS  Y VIEW', x0 + 4, ty + 3 * 13 + 3, '#b8b6e8');
  }
}
