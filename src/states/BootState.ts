import type { Game, State } from '../core/Game';
import { PAL } from '../render/PixelFont';
import { blink, headline, label } from '../ui/draw';

const CHECKS = [
  'PROGRAM ROM',
  'GRAPHICS ROM',
  'SOUND ROM',
  'WORK RAM',
  'POLYGON ENGINE',
  'TEXTURE RAM',
  'I/O BOARD',
  'STEERING CENTER',
];

/** Power-on self test, like a cabinet being switched on. */
export class BootState implements State {
  readonly name = 'boot';
  private t = 0;

  constructor(private game: Game) {}

  update(dt: number): void {
    this.t += dt;
    const inp = this.game.input;
    if (inp.pressed('service')) {
      this.game.setState(this.game.states.service());
      return;
    }
    const skip = this.t > 0.4 && (inp.pressed('start') || inp.pressed('confirm'));
    if (this.t > 4.6 || skip) this.game.setState(this.game.states.attract('title'));
  }

  render(): void {
    const r = this.game.renderer;
    const ctx = r.hud;
    const W = r.lowW;
    const H = r.lowH;
    r.clearScene(0x000000);
    ctx.fillStyle = '#000010';
    ctx.fillRect(0, 0, W, H);
    const t = this.t;
    if (t < 0.25) {
      // power-on flash line
      const k = t / 0.25;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, H / 2 - k * H * 0.5, W, Math.max(2, k * H));
      return;
    }
    const x = 40;
    label(ctx, "TURBO APEX '98  SYSTEM CHECK", x, 30, '#ffffff');
    label(ctx, 'VER 1.02  (C)1998 APEX ARCADE WORKS', x, 44, '#8080c0');
    CHECKS.forEach((c, i) => {
      const at = 0.5 + i * 0.22;
      if (t < at) return;
      const y = 74 + i * 16;
      label(ctx, c.padEnd(20, '.'), x, y, '#c0c0ff');
      if (t > at + 0.12) label(ctx, 'OK', x + 176, y, '#40ff60');
      else if (blink(t, 10)) label(ctx, '..', x + 176, y, '#ffff40');
    });
    const done = 0.5 + CHECKS.length * 0.22 + 0.2;
    if (t > done) {
      label(ctx, 'ALL SYSTEMS GO', x, 74 + CHECKS.length * 16 + 12, '#ffff40');
      if (t > done + 0.5) headline(ctx, 'APEX ARCADE WORKS', W / 2, H - 60, 2, PAL.chrome);
    }
  }
}
