import { SONGS } from '../audio/Songs';
import type { Game, State } from '../core/Game';
import { clamp } from '../core/math';
import { DIFFICULTY_NAMES } from '../core/Settings';
import { clearBestLaps, clearScores } from '../core/Storage';
import { PAL } from '../render/PixelFont';
import { blink, headline, label } from '../ui/draw';

interface Item {
  label: string;
  value?: () => string;
  adj?: (d: number) => void;
  act?: () => void;
}

const SONG_IDS = Object.keys(SONGS);

/** Operator TEST MODE (press 9 / F2): settings, sound test, input test, ranking reset. */
export class ServiceState implements State {
  readonly name = 'service';
  private sel = 0;
  private items: Item[];
  private sub: 'menu' | 'input' = 'menu';
  private song = 0;
  private clearArmed = false;
  private notice = '';
  private noticeT = 0;
  private t = 0;

  constructor(private game: Game) {
    const g = game;
    const s = g.settings;
    const save = () => g.saveSettings();
    const tog = (k: 'crt' | 'curvature' | 'voice' | 'demoSound') => () => {
      s[k] = !s[k];
      save();
    };
    this.items = [
      { label: 'DIFFICULTY', value: () => DIFFICULTY_NAMES[s.difficulty], adj: (d) => ((s.difficulty = clamp(s.difficulty + d, 0, 2) as 0 | 1 | 2), save()) },
      { label: 'CRT FILTER', value: () => (s.crt ? 'ON' : 'OFF'), adj: tog('crt'), act: tog('crt') },
      { label: 'SCREEN CURVATURE', value: () => (s.curvature ? 'ON' : 'OFF'), adj: tog('curvature'), act: tog('curvature') },
      {
        label: 'SCREEN ASPECT',
        value: () => (s.aspect === 'wide' ? 'WIDE' : '4:3'),
        adj: () => ((s.aspect = s.aspect === 'wide' ? '4:3' : 'wide'), save()),
        act: () => ((s.aspect = s.aspect === 'wide' ? '4:3' : 'wide'), save()),
      },
      { label: 'MUSIC VOLUME', value: () => `${s.music}`, adj: (d) => ((s.music = clamp(s.music + d, 0, 10)), save()) },
      { label: 'SOUND FX VOLUME', value: () => `${s.sfx}`, adj: (d) => ((s.sfx = clamp(s.sfx + d, 0, 10)), save()) },
      { label: 'ANNOUNCER', value: () => (s.voice ? 'ON' : 'OFF'), adj: tog('voice'), act: tog('voice') },
      { label: 'ATTRACT SOUND', value: () => (s.demoSound ? 'ON' : 'OFF'), adj: tog('demoSound'), act: tog('demoSound') },
      {
        label: 'SOUND TEST',
        value: () => SONGS[SONG_IDS[this.song]].title,
        adj: (d) => (this.song = (this.song + d + SONG_IDS.length) % SONG_IDS.length),
        act: () => {
          g.unlockAudio();
          if (g.music?.current === SONG_IDS[this.song]) g.stopMusic();
          else g.playMusic(SONG_IDS[this.song]);
        },
      },
      {
        label: 'VOICE TEST',
        act: () => {
          g.unlockAudio();
          g.announcer.say('welcome', 2, 0);
        },
      },
      { label: 'INPUT TEST', act: () => (this.sub = 'input') },
      {
        label: 'CLEAR RANKINGS',
        value: () => (this.clearArmed ? 'PRESS AGAIN' : ''),
        act: () => {
          if (!this.clearArmed) {
            this.clearArmed = true;
            return;
          }
          clearScores();
          clearBestLaps();
          this.clearArmed = false;
          this.flash('RANKINGS CLEARED');
        },
      },
      { label: 'EXIT', act: () => this.exitMode() },
    ];
  }

  private flash(s: string): void {
    this.notice = s;
    this.noticeT = 2;
  }

  enter(): void {
    this.game.stopMusic(0.2);
  }

  exit(): void {
    this.game.stopMusic(0.2);
  }

  private exitMode(): void {
    this.game.setState(this.game.states.attract('title'));
  }

  update(dt: number): void {
    const g = this.game;
    const inp = g.input;
    const a = g.audio;
    this.t += dt;
    this.noticeT = Math.max(0, this.noticeT - dt);
    if (this.sub === 'input') {
      if (inp.pressed('back') || inp.pressed('service')) {
        this.sub = 'menu';
        a?.cancel();
      }
      return;
    }
    if (inp.pressed('service')) {
      this.exitMode();
      return;
    }
    const n = this.items.length;
    if (inp.repeat('up')) {
      this.sel = (this.sel + n - 1) % n;
      this.clearArmed = false;
      a?.cursor();
    }
    if (inp.repeat('down')) {
      this.sel = (this.sel + 1) % n;
      this.clearArmed = false;
      a?.cursor();
    }
    const it = this.items[this.sel];
    if (it.adj && (inp.repeat('left') || inp.repeat('right'))) {
      it.adj(inp.repeat('left') ? -1 : 1);
      a?.cursor();
    }
    if ((inp.pressed('start') || inp.pressed('confirm')) && it.act) {
      a?.confirm();
      it.act();
    } else if (inp.pressed('back')) this.exitMode();
  }

  render(): void {
    const g = this.game;
    const r = g.renderer;
    const ctx = r.hud;
    const W = r.lowW;
    const H = r.lowH;
    r.clearScene(0);
    ctx.fillStyle = '#000040';
    ctx.fillRect(0, 0, W, H);
    if (this.sub === 'input') {
      this.drawInput(ctx, W, H);
      return;
    }
    headline(ctx, 'TEST MODE', W / 2, 12, 2, PAL.ice);
    label(ctx, "TURBO APEX '98  VER 1.02", W / 2, 32, '#8080c0', 'center');
    const x = W / 2 - 170;
    this.items.forEach((it, i) => {
      const y = 52 + i * 19;
      const sel = i === this.sel;
      if (sel) {
        ctx.fillStyle = 'rgba(255,255,255,0.15)';
        ctx.fillRect(x - 6, y - 4, 352, 16);
        label(ctx, '▶', x - 2, y, blink(this.t, 3) ? '#ffff40' : '#ff4040');
      }
      label(ctx, it.label, x + 14, y, sel ? '#ffffff' : '#c0c0ff');
      if (it.value) label(ctx, it.value(), x + 340, y, sel ? '#ffff40' : '#40ff60', 'right');
    });
    label(ctx, '▲▼ SELECT  ◀▶ CHANGE  ENTER EXECUTE', W / 2, H - 30, '#8080c0', 'center');
    if (this.noticeT > 0) headline(ctx, this.notice, W / 2, H / 2, 2, PAL.lime);
  }

  private drawInput(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    const inp = this.game.input;
    headline(ctx, 'INPUT TEST', W / 2, 12, 2, PAL.ice);
    const cx = W / 2;
    // steering bar
    label(ctx, 'STEERING', cx - 150, 60, '#ffffff');
    ctx.fillStyle = '#202060';
    ctx.fillRect(cx - 150, 74, 300, 14);
    ctx.fillStyle = '#ffff40';
    ctx.fillRect(cx + inp.steer * 145 - 3, 72, 6, 18);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - 1, 72, 2, 18);
    const bar = (name: string, v: number, y: number, col: string) => {
      label(ctx, name, cx - 150, y, '#ffffff');
      ctx.fillStyle = '#202060';
      ctx.fillRect(cx - 60, y - 2, 210, 12);
      ctx.fillStyle = col;
      ctx.fillRect(cx - 60, y - 2, 210 * v, 12);
    };
    bar('ACCEL', inp.throttle, 106, '#40ff60');
    bar('BRAKE', inp.brake, 126, '#ff4040');
    const btns: [string, Parameters<typeof inp.down>[0]][] = [
      ['DRIFT', 'drift'],
      ['GEAR UP', 'gearUp'],
      ['GEAR DOWN', 'gearDown'],
      ['VIEW', 'camera'],
      ['START', 'start'],
      ['PAUSE', 'pause'],
    ];
    btns.forEach(([n, act], i) => {
      const y = 156 + i * 16;
      label(ctx, n, cx - 150, y, '#ffffff');
      label(ctx, inp.down(act) ? 'ON' : 'OFF', cx + 40, y, inp.down(act) ? '#40ff60' : '#606090');
    });
    label(ctx, `GAMEPAD ${inp.gamepadConnected ? 'CONNECTED' : 'NOT FOUND'}`, cx, H - 56, inp.gamepadConnected ? '#40ff60' : '#ff8080', 'center');
    label(ctx, 'PRESS ESC TO RETURN', cx, H - 30, '#8080c0', 'center');
  }
}
