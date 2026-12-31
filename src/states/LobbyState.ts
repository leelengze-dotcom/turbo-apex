import type { Game, State } from '../core/Game';
import { Net } from '../net/Net';
import { PAL } from '../render/PixelFont';
import { blink, cyclePal, headline, label, panel, retroSunset } from '../ui/draw';

type Screen = 'menu' | 'connecting' | 'waiting' | 'entry' | 'joined';
const ITEMS = ['CREATE ROOM', 'JOIN ROOM', 'BACK'] as const;

/** ONLINE VS lobby: create a room (and wait for a friend) or join one with its code. */
export class LobbyState implements State {
  readonly name = 'lobby';
  private screen: Screen = 'menu';
  private sel = 0;
  private t = 0;
  private code = '';
  private notice = '';
  private noticeT = 0;
  private joinedT = 0;

  constructor(
    private game: Game,
    notice?: string,
  ) {
    if (notice) this.flash(notice);
    const net = game.net;
    // back here from a race or selection while still holding a room: keep waiting in it
    if (net?.connected && net.role === 'host') this.screen = net.peer ? 'joined' : 'waiting';
    else if (net && !net.connected) {
      net.close();
      game.net = null;
    }
  }

  enter(): void {
    const g = this.game;
    g.renderer.onResize = () => g.showroom.setAspect(g.renderer.aspect);
    if (g.music?.current !== 'select') g.playMusic('select');
  }

  private flash(s: string): void {
    this.notice = s;
    this.noticeT = 3.5;
  }

  private leave(toTitle: boolean): void {
    const g = this.game;
    g.net?.close();
    g.net = null;
    g.match = null;
    if (toTitle) g.setState(g.states.attract('title'));
    else this.screen = 'menu';
  }

  private async connect(action: { create: true } | { join: string }): Promise<void> {
    const g = this.game;
    const net = g.net ?? new Net(Net.defaultUrl());
    g.net = net;
    this.screen = 'connecting';
    const ok = await net.open(action);
    if (g.state !== this) return;
    if (!ok) {
      g.audio?.cancel();
      this.flash(net.error || 'CANNOT CONNECT');
      g.net = null;
      this.screen = 'join' in action ? 'entry' : 'menu';
      return;
    }
    g.audio?.confirm();
    if (net.role === 'host') this.screen = 'waiting';
    else {
      this.screen = 'joined';
      this.joinedT = 0;
      g.announcer.say('welcome', 1, 0);
    }
  }

  update(dt: number): void {
    const g = this.game;
    const inp = g.input;
    const a = g.audio;
    this.t += dt;
    this.noticeT = Math.max(0, this.noticeT - dt);
    g.showroom.update(dt);

    for (const m of g.net?.drain() ?? []) {
      if (m.k === 'peer-joined') {
        this.screen = 'joined';
        this.joinedT = 0;
        a?.confirm();
        g.announcer.say('welcome', 1, 0);
      } else if (m.k === 'peer-left') {
        if (g.net?.connected) {
          this.screen = 'waiting';
          this.flash('RIVAL LEFT');
        } else {
          this.leave(false);
          this.flash('RIVAL LEFT');
        }
      } else if (m.k === 'closed') {
        this.leave(false);
        this.flash('CONNECTION LOST');
      }
    }

    switch (this.screen) {
      case 'menu':
        if (inp.repeat('up')) {
          this.sel = (this.sel + ITEMS.length - 1) % ITEMS.length;
          a?.cursor();
        }
        if (inp.repeat('down')) {
          this.sel = (this.sel + 1) % ITEMS.length;
          a?.cursor();
        }
        if (inp.pressed('pause')) {
          a?.cancel();
          g.setState(g.states.select());
          return;
        }
        if (inp.pressed('start') || inp.pressed('confirm')) {
          const it = ITEMS[this.sel];
          if (it === 'CREATE ROOM') {
            a?.confirm();
            void this.connect({ create: true });
          } else if (it === 'JOIN ROOM') {
            a?.confirm();
            this.code = '';
            this.screen = 'entry';
          } else {
            a?.cancel();
            g.setState(g.states.select());
          }
        }
        break;
      case 'entry':
        for (const ch of inp.typed) {
          if (ch === '\b') this.code = this.code.slice(0, -1);
          else if (/[A-Z]/.test(ch) && this.code.length < 4) this.code += ch;
          a?.cursor();
        }
        if (inp.pressed('pause')) {
          a?.cancel();
          this.screen = 'menu';
        } else if (inp.pressed('start') && this.code.length === 4) {
          void this.connect({ join: this.code });
        }
        break;
      case 'waiting':
        if (inp.pressed('pause')) {
          a?.cancel();
          this.leave(false);
        }
        break;
      case 'joined':
        this.joinedT += dt;
        if (this.joinedT > 1.6) {
          g.setState(g.states.select(true));
          return;
        }
        break;
      case 'connecting':
        if (inp.pressed('pause')) this.leave(false);
        break;
    }
  }

  render(): void {
    const g = this.game;
    const r = g.renderer;
    const ctx = r.hud;
    const W = r.lowW;
    const H = r.lowH;
    const t = this.t;
    r.clearScene(0);
    retroSunset(ctx, W, H, g.time, 150);
    headline(ctx, 'ONLINE VS', W / 2, 14, 4, cyclePal(g.time, 3));
    label(ctx, 'RACE A FRIEND ON ANOTHER COMPUTER', W / 2, 52, '#ffffff', 'center');
    const px = W / 2 - 170;
    const py = 74;
    panel(ctx, px, py, 340, 170, 'rgba(10,4,40,0.84)', '#ff5cc8');
    const net = g.net;
    switch (this.screen) {
      case 'menu':
        ITEMS.forEach((it, i) => {
          const y = py + 34 + i * 34;
          const sel = i === this.sel;
          if (sel) {
            ctx.fillStyle = 'rgba(255,60,180,0.35)';
            ctx.fillRect(px + 30, y - 6, 280, 26);
            label(ctx, '▶', px + 42, y + 3, blink(t, 3) ? '#ffff40' : '#ff9be0');
          }
          headline(ctx, it, W / 2, y, 2, sel ? PAL.gold : PAL.chrome);
        });
        label(ctx, '▲▼ CHOOSE   ENTER OK   ESC BACK', W / 2, py + 180, '#8ff0ff', 'center');
        break;
      case 'entry': {
        headline(ctx, 'ENTER ROOM CODE', W / 2, py + 18, 2, PAL.ice);
        for (let i = 0; i < 4; i++) {
          const bx = W / 2 - 92 + i * 48;
          const by = py + 56;
          const cur = i === this.code.length;
          ctx.fillStyle = '#000';
          ctx.fillRect(bx - 2, by - 2, 44, 52);
          ctx.fillStyle = cur && blink(t, 3) ? '#5a2a9a' : '#241a5a';
          ctx.fillRect(bx, by, 40, 48);
          if (this.code[i]) headline(ctx, this.code[i], bx + 20, by + 9, 4, PAL.gold);
        }
        label(ctx, 'TYPE THE 4 LETTERS YOUR FRIEND GOT', W / 2, py + 124, '#ffffff', 'center');
        if (this.code.length === 4 && blink(t, 2)) headline(ctx, 'PRESS ENTER', W / 2, py + 142, 1, PAL.lime);
        label(ctx, 'BACKSPACE DELETE   ESC BACK', W / 2, py + 180, '#8ff0ff', 'center');
        break;
      }
      case 'connecting':
        if (blink(t, 3, 0.7)) headline(ctx, 'CONNECTING...', W / 2, py + 72, 2, PAL.ice);
        break;
      case 'waiting':
        label(ctx, 'YOUR ROOM CODE', W / 2, py + 16, '#8ff0ff', 'center');
        headline(ctx, net?.code ?? '----', W / 2, py + 34, 6, PAL.gold, 'center', 4);
        label(ctx, 'TELL YOUR FRIEND THIS CODE.', W / 2, py + 96, '#ffffff', 'center');
        label(ctx, 'THEY CHOOSE ONLINE VS, THEN JOIN ROOM.', W / 2, py + 110, '#ffffff', 'center');
        if (blink(t, 1.5, 0.7)) headline(ctx, 'WAITING FOR RIVAL...', W / 2, py + 136, 1, PAL.pink);
        label(ctx, 'ESC CLOSE ROOM', W / 2, py + 180, '#8ff0ff', 'center');
        break;
      case 'joined':
        headline(ctx, net?.role === 'host' ? 'RIVAL JOINED!' : 'JOINED ROOM!', W / 2, py + 50, 3, cyclePal(g.time, 6));
        headline(ctx, net?.code ?? '', W / 2, py + 100, 3, PAL.gold, 'center', 2);
        break;
    }
    if (this.noticeT > 0 && blink(t, 4, 0.8)) headline(ctx, this.notice, W / 2, py + 196, 2, PAL.red);
  }
}
