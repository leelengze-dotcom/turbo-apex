import type { Game, State } from '../core/Game';
import { PAL } from '../render/PixelFont';
import { blink, headline, label } from '../ui/draw';

export class GameOverState implements State {
  readonly name = 'gameover';
  private t = 0;

  constructor(private game: Game) {}

  enter(): void {
    const g = this.game;
    g.stopMusic(0.3);
    g.audio?.gameOverJingle();
    g.announcer.say('gameOver', 2, 0);
    setTimeout(() => this.game.state === this && g.announcer.say('thanks', 1, 0), 2200);
  }

  update(dt: number): void {
    const g = this.game;
    this.t += dt;
    if (g.input.pressed('start') && this.t > 0.8) {
      g.audio?.confirm();
      g.setState(g.states.select());
      return;
    }
    if (this.t > 6.5) g.setState(g.states.attract('ranking'));
  }

  render(): void {
    const g = this.game;
    const r = g.renderer;
    const ctx = r.hud;
    const W = r.lowW;
    const H = r.lowH;
    r.clearScene(0);
    ctx.fillStyle = '#05020f';
    ctx.fillRect(0, 0, W, H);
    const k = Math.min(1, this.t / 0.6);
    const y = -60 + k * (H * 0.3 + 60);
    headline(ctx, 'GAME OVER', W / 2, y, 6, PAL.red);
    if (this.t > 1.2) headline(ctx, 'THANK YOU FOR PLAYING!', W / 2, H * 0.58, 2, PAL.ice);
    if (blink(this.t, 2)) headline(ctx, 'PRESS START TO PLAY AGAIN', W / 2, H * 0.74, 1, PAL.gold);
  }
}
