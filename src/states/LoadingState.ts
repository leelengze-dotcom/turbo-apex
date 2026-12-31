import type { Game, State } from '../core/Game';
import { PAL } from '../render/PixelFont';
import { trackById } from '../track/tracks';
import type { World } from '../track/World';
import { blink, checkerStrip, headline, label } from '../ui/draw';

/** Shows NOW LOADING for a frame, builds the world, then hands over. */
export class LoadingState implements State {
  readonly name = 'loading';
  private frames = 0;
  private t = 0;

  constructor(
    private game: Game,
    private trackId: string,
    private then: (w: World) => State,
  ) {}

  update(dt: number): void {
    this.t += dt;
    this.frames++;
    // let at least two frames present the loading screen before the heavy build
    if (this.frames === 3) {
      const w = this.game.world(this.trackId);
      this.game.setState(this.then(w));
    }
  }

  render(): void {
    const r = this.game.renderer;
    const ctx = r.hud;
    const W = r.lowW;
    const H = r.lowH;
    r.clearScene(0x000000);
    ctx.fillStyle = '#08061a';
    ctx.fillRect(0, 0, W, H);
    checkerStrip(ctx, 0, 40, W, 16, this.t * 60);
    checkerStrip(ctx, 0, H - 56, W, 16, -this.t * 60);
    const def = trackById(this.trackId);
    headline(ctx, def.name, W / 2, H / 2 - 40, 2, PAL.gold);
    label(ctx, def.subtitle, W / 2, H / 2 - 16, '#8ff0ff', 'center');
    if (blink(this.t, 3, 0.7)) headline(ctx, 'NOW LOADING', W / 2, H / 2 + 14, 2, PAL.ice);
  }
}
