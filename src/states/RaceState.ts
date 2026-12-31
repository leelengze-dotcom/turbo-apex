import * as THREE from 'three';
import type { Game, State } from '../core/Game';
import { clamp, formatRaceTime, ordinal } from '../core/math';
import { DIFFICULTY_NAMES } from '../core/Settings';
import { getBestLap, setBestLap } from '../core/Storage';
import { PAL } from '../render/PixelFont';
import { Race, type RaceEvent } from '../race/Race';
import { RaceView } from '../race/RaceView';
import type { World } from '../track/World';
import { blink, cyclePal, headline, label, panel, slantBar, stars } from '../ui/draw';
import { AIDriver } from '../vehicles/AIDriver';
import { newInput } from '../vehicles/CarPhysics';
import type { PeerSetup } from '../net/Net';
import { carById } from '../vehicles/CarSpecs';

const TAG = new THREE.Vector3();
const INTRO_TIME = 3.6;
/** Online: snapshots per second sent to the other player. */
const SNAP_HZ = 20;
/** Online: how long a finished player waits for the rival before the results. */
const WAIT_RIVAL = 30;
const VIEWS = ['chase', 'near', 'cockpit'] as const;

export interface RaceResult {
  trackId: string;
  carId: string;
  paint: number;
  manual: boolean;
  place: number;
  total: number; // seconds
  best: number; // seconds
  laps: number[];
  continues: number;
  standings: { name: string; car: string; num: number; time: number; player: boolean; finished: boolean; rival?: boolean }[];
  recordLap: boolean;
  /** Played online VS (no ranking entry; back to the online selection afterwards). */
  online?: boolean;
}

type PauseItem = { id: string; label: () => string; act?: () => void; adj?: (d: number) => void };

export class RaceState implements State {
  readonly name = 'race';
  readonly race: Race;
  readonly view: RaceView;
  private input = newInput();
  private paused = false;
  private pauseSel = 0;
  private pauseItems: PauseItem[];
  private continueT = -1;
  private timeupT = 0;
  private finishT = 0;
  private lastTick = -1;
  private quitConfirm = false;
  private viewIdx = 0;
  /** Online VS race (stays true after the rival leaves: no clock, no continues). */
  private online = false;
  /** Online and the other player is still connected. */
  private linked = false;
  private peerLoaded = false;
  private snapAcc = 0;
  private waitT = 0;

  constructor(
    private game: Game,
    private world: World,
  ) {
    const s = game.session;
    const spec = carById(s.carId);
    const m = game.match;
    const net = game.net;
    if (m && net?.connected) {
      const setup = (p: PeerSetup) => {
        const sp = carById(p.car);
        return { spec: sp, paint: sp.paints[p.paint] ?? sp.paints[0], manual: p.manual };
      };
      this.online = true;
      this.linked = net.peer;
      this.race = new Race(world, {
        demo: false,
        difficulty: m.difficulty,
        seed: m.seed,
        online: { role: net.role, host: setup(m.host), guest: setup(m.guest) },
      });
    } else
      this.race = new Race(world, {
        demo: false,
        player: { spec, paint: spec.paints[s.paint] ?? spec.paints[0], manual: s.manual },
        difficulty: game.settings.difficulty,
      });
    this.view = new RaceView(game, this.race, this.race.player!, true);
    this.view.cam.setSpecial('intro');
    if (game.autopilot) {
      this.race.autopilot = true;
      this.race.player!.ai = new AIDriver(1, 1);
    }
    this.pauseItems = this.buildPauseMenu();
  }

  enter(): void {
    const g = this.game;
    g.renderer.onResize = () => {
      this.view.setAspect(g.renderer.aspect);
      g.showroom.setAspect(g.renderer.aspect);
    };
    this.view.setAspect(g.renderer.aspect);
    g.stopMusic(0.6);
    if (this.online) g.net?.send({ k: 'loaded' });
    g.announcer.say(this.world.def.id as 'sunshine', 2, 0);
    setTimeout(() => this.race.phase === 'intro' && g.announcer.say('ready', 1, 0), 1600);
  }

  exit(): void {
    this.view.dispose();
    this.race.dispose();
    this.game.stopMusic(0.4);
  }

  autoPause(): void {
    // an online race cannot stop for one player
    if (this.online) return;
    if (!this.paused && (this.race.phase === 'racing' || this.race.phase === 'countdown')) this.setPaused(true);
  }

  private setPaused(p: boolean): void {
    this.paused = p;
    this.quitConfirm = false;
    const a = this.game.audio;
    if (a && !this.online) {
      if (p) void a.ctx.suspend();
      else a.resume();
    }
    if (p) this.pauseSel = 0;
  }

  private buildPauseMenu(): PauseItem[] {
    const g = this.game;
    const s = g.settings;
    const items: PauseItem[] = [
      { id: 'resume', label: () => 'RESUME', act: () => this.setPaused(false) },
      {
        id: 'restart',
        label: () => 'RESTART RACE',
        act: () => {
          this.setPaused(false);
          g.setState(new RaceState(g, this.world));
        },
      },
      {
        id: 'view',
        label: () => `VIEW       ${VIEWS[this.viewIdx].toUpperCase()}`,
        adj: (d) => this.setView((this.viewIdx + d + 3) % 3),
        act: () => this.setView((this.viewIdx + 1) % 3),
      },
      {
        id: 'crt',
        label: () => `CRT FILTER ${s.crt ? 'ON' : 'OFF'}`,
        adj: () => ((s.crt = !s.crt), g.saveSettings()),
        act: () => ((s.crt = !s.crt), g.saveSettings()),
      },
      {
        id: 'curve',
        label: () => `CURVATURE  ${s.curvature ? 'ON' : 'OFF'}`,
        adj: () => ((s.curvature = !s.curvature), g.saveSettings()),
        act: () => ((s.curvature = !s.curvature), g.saveSettings()),
      },
      {
        id: 'aspect',
        label: () => `SCREEN     ${s.aspect === 'wide' ? 'WIDE' : '4:3'}`,
        adj: () => ((s.aspect = s.aspect === 'wide' ? '4:3' : 'wide'), g.saveSettings()),
        act: () => ((s.aspect = s.aspect === 'wide' ? '4:3' : 'wide'), g.saveSettings()),
      },
      {
        id: 'music',
        label: () => `MUSIC      ${'|'.repeat(s.music).padEnd(10, '.')}`,
        adj: (d) => ((s.music = clamp(s.music + d, 0, 10)), g.saveSettings()),
      },
      {
        id: 'sfx',
        label: () => `SOUND FX   ${'|'.repeat(s.sfx).padEnd(10, '.')}`,
        adj: (d) => ((s.sfx = clamp(s.sfx + d, 0, 10)), g.saveSettings()),
      },
      {
        id: 'voice',
        label: () => `ANNOUNCER  ${s.voice ? 'ON' : 'OFF'}`,
        adj: () => ((s.voice = !s.voice), g.saveSettings()),
        act: () => ((s.voice = !s.voice), g.saveSettings()),
      },
      {
        id: 'quit',
        label: () => (this.quitConfirm ? 'QUIT? PRESS AGAIN' : 'QUIT GAME'),
        act: () => {
          if (!this.quitConfirm) {
            this.quitConfirm = true;
            return;
          }
          this.setPaused(false);
          if (this.online) {
            g.net?.close();
            g.net = null;
            g.match = null;
          }
          g.setState(g.states.attract('title'));
        },
      },
    ];
    // online the race goes on while the menu is open, and cannot be restarted
    return this.online ? items.filter((it) => it.id !== 'restart') : items;
  }

  /** Online: take the other player's messages and send ours. */
  private updateNet(dt: number): void {
    const g = this.game;
    const net = g.net;
    if (!this.online || !net) return;
    const race = this.race;
    for (const m of net.drain()) {
      if (m.k === 'snap') {
        // both race clocks started together, so the sender's clock tells how old this is;
        // that stays steady when packets bunch up (an average latency would not)
        const age = race.raceTime > 0 && m.t > 0 ? race.raceTime - m.t : net.rtt / 2;
        race.applySnapshot(m.cars, Math.min(0.5, Math.max(0, age)));
      }
      else if (m.k === 'loaded') this.peerLoaded = true;
      else if (m.k === 'countdown' && race.phase === 'intro') this.beginCountdown(Math.min(0.5, net.rtt / 2));
      else if (m.k === 'peer-left' || m.k === 'closed' || m.k === 'bye') this.rivalGone();
    }
    if (!this.linked) return;
    // host: start once the intro has played and the guest has its course loaded
    if (net.role === 'host' && race.phase === 'intro' && this.peerLoaded) {
      if (race.phaseTime > INTRO_TIME || (g.input.pressed('start') && race.phaseTime > 0.5)) {
        net.send({ k: 'countdown' });
        this.beginCountdown(0);
      }
    }
    this.snapAcc += dt;
    if (this.snapAcc >= 1 / SNAP_HZ) {
      this.snapAcc = Math.min(this.snapAcc - 1 / SNAP_HZ, 1 / SNAP_HZ);
      net.send({ k: 'snap', t: race.raceTime, cars: race.snapshot() });
    }
  }

  private beginCountdown(lead: number): void {
    this.race.startCountdown();
    this.race.phaseTime = lead;
    this.view.cam.setSpecial('none');
    this.view.cam.cut();
  }

  private rivalGone(): void {
    if (!this.linked) return;
    this.linked = false;
    this.race.dropRemote();
    const g = this.game;
    g.net?.close();
    g.net = null;
    g.match = null;
    this.view.hud.message('info', 'RIVAL LEFT', 'THE RACE GOES ON', 2.6);
    if (this.race.phase === 'intro') this.beginCountdown(0);
  }

  private setView(i: number): void {
    this.viewIdx = i;
    this.view.cam.mode = VIEWS[i];
    this.view.cam.cut();
  }

  update(dt: number): void {
    const g = this.game;
    const inp = g.input;
    const race = this.race;
    this.view.ensureAudio(true);
    this.updateNet(dt);
    if (g.state !== this) return;

    if (this.paused) {
      this.updatePause();
      // online the world does not stop: the car coasts while the menu is open
      if (!this.online || !this.paused || g.state !== this) return;
    } else if (inp.pressed('pause') && race.phase !== 'finished' && this.continueT < 0) {
      g.audio?.cursor();
      this.setPaused(true);
      if (!this.online) return;
    }

    // ---------------------------------------------------------------- input
    const me = race.player!;
    // the car accelerates by itself once the race is on; braking lifts off the gas
    // (and holding the brake when stopped reverses). During the countdown W/up still
    // revs the engine for the optional boost start.
    const autoGas = race.phase === 'racing' && inp.brake < 0.05;
    this.input.throttle = autoGas ? 1 : inp.throttle;
    this.input.brake = inp.brake;
    this.input.steer = inp.steer;
    this.input.drift = inp.down('drift');
    if (inp.pressed('gearUp')) this.input.shiftUp = true;
    if (inp.pressed('gearDown')) this.input.shiftDown = true;
    if (inp.pressed('camera') && race.phase !== 'intro') {
      this.setView((this.viewIdx + 1) % 3);
      g.audio?.cursor();
    }

    // ---------------------------------------------------------------- phases
    if (race.phase === 'intro' && !this.online) {
      if (race.phaseTime > INTRO_TIME || (inp.pressed('start') && race.phaseTime > 0.5)) this.beginCountdown(0);
    }
    if (race.phase === 'timeup') this.updateTimeUp(dt);
    if (race.phase === 'finished') {
      this.finishT += dt;
      if (this.finishT > 1.2) this.view.cam.setSpecial('orbit');
      // online: give the rival time to cross the line so both see the same result
      const rival = race.rival;
      const waiting = this.linked && !!rival && !rival.finished && this.finishT < WAIT_RIVAL;
      if (waiting) this.waitT = this.finishT;
      if (!waiting && (this.finishT > Math.max(7, this.waitT + 3) || (this.finishT > 2.5 && inp.pressed('start')))) {
        g.setState(g.states.results(this.result()));
        return;
      }
    }

    const sim = this.continueT >= 0 ? dt * 0.25 : dt;
    this.view.simulate(sim, race.phase === 'timeup' || this.paused ? null : this.input);
    this.handleEvents(race.events.splice(0));
    this.view.present(dt);
    this.view.updateAudio(false, me.input.throttle);

    // countdown ticks in the last 10 s
    if (race.phase === 'racing') {
      const sec = Math.ceil(race.timeLeft);
      if (sec <= 10 && sec !== this.lastTick && sec > 0) g.audio?.tick();
      this.lastTick = sec;
    }
  }

  private updateTimeUp(dt: number): void {
    const g = this.game;
    this.timeupT += dt;
    if (this.timeupT > 2.4 && this.continueT < 0) {
      this.continueT = 10.99;
      // the TIME OVER banner has had its moment; keep the continue screen clean
      this.view.hud.clear();
      g.announcer.say('continue', 2, 0);
      g.playMusic('gameover');
    }
    if (this.continueT >= 0) {
      const before = Math.floor(this.continueT);
      this.continueT -= dt;
      if (Math.floor(this.continueT) !== before && this.continueT > 0) g.audio?.tick();
      if (g.input.pressed('start')) {
        g.audio?.confirm();
        this.continueT = -1;
        this.timeupT = 0;
        this.race.continueRace();
        this.view.hud.clear();
        this.view.hud.message('go', 'GO!!', '', 1.2);
        g.announcer.say('go', 2, 0);
        g.playMusic(this.world.def.music);
      }
      if (this.continueT < 0 && this.continueT > -1) {
        this.continueT = -1;
        g.setState(g.states.gameOver());
      }
    }
  }

  private updatePause(): void {
    const inp = this.game.input;
    const a = this.game.audio;
    const items = this.pauseItems;
    if (inp.pressed('pause') && !inp.pressed('back')) {
      this.setPaused(false);
      return;
    }
    if (inp.repeat('up')) {
      this.pauseSel = (this.pauseSel + items.length - 1) % items.length;
      this.quitConfirm = false;
      a?.cursor();
    }
    if (inp.repeat('down')) {
      this.pauseSel = (this.pauseSel + 1) % items.length;
      this.quitConfirm = false;
      a?.cursor();
    }
    const it = items[this.pauseSel];
    if (inp.repeat('left') && it.adj) {
      it.adj(-1);
      this.game.audio?.cursor();
    }
    if (inp.repeat('right') && it.adj) {
      it.adj(1);
      this.game.audio?.cursor();
    }
    if ((inp.pressed('start') || inp.pressed('confirm')) && it.act) {
      this.game.audio?.confirm();
      it.act();
    } else if (inp.pressed('back')) this.setPaused(false);
  }

  private handleEvents(evs: RaceEvent[]): void {
    const g = this.game;
    const a = g.audio;
    const ann = g.announcer;
    const hud = this.view.hud;
    for (const e of evs) {
      switch (e.type) {
        case 'countdown':
          a?.beep(false);
          hud.message('count', `${e.n}`, '', 1);
          ann.say(e.n === 3 ? 'three' : e.n === 2 ? 'two' : 'one', 2, 0);
          break;
        case 'go':
          a?.beep(true);
          hud.message('go', 'GO!!', '', 1.3);
          ann.say('go', 2, 0);
          g.playMusic(this.world.def.music);
          break;
        case 'launch':
          if (e.result === 'great') {
            hud.message('launch', 'GREAT START!', '', 1.6);
            ann.say('greatStart', 1, 0);
          } else if (e.result === 'spin') hud.message('launch', 'WHEELSPIN!', '', 1.4);
          break;
        case 'checkpoint':
          a?.checkpoint();
          setTimeout(() => a?.extend(), 350);
          hud.message('checkpoint', 'CHECKPOINT', `EXTENDED TIME +${e.extend}`, 2.6);
          ann.say('checkpoint', 2, 0);
          break;
        case 'lap':
          hud.lap(e.time, e.best);
          break;
        case 'finalLap':
          hud.message('final', 'FINAL LAP', '', 2.6);
          setTimeout(() => ann.say('finalLap', 1, 0), 900);
          a?.cheer(0.25, 2);
          break;
        case 'finish': {
          const win = e.place === 1;
          hud.clear();
          hud.message('goal', 'GOAL!', `${ordinal(e.place)} PLACE`, 99);
          ann.say(win ? 'finishWin' : 'finish', 2, 0);
          a?.cheer(0.45, 3.5);
          g.stopMusic(0.3);
          if (win) a?.fanfare();
          const me = this.race.player!;
          const best = this.race.bestLap;
          const rec = getBestLap(this.world.def.id);
          if (!rec || best * 1000 < rec.time) this.recordLap = true;
          void me;
          break;
        }
        case 'timeup':
          hud.clear();
          hud.message('timeup', 'TIME OVER', '', 99);
          ann.say('timeUp', 2, 0);
          g.stopMusic(0.8);
          break;
        case 'hurry':
          hud.message('hurry', 'HURRY UP!', '', 3);
          ann.say('hurry', 1, 10);
          break;
        case 'position':
          if (e.to < e.from) {
            if (e.to === 1) ann.say('first', 0, 15);
            else ann.say('overtake', 0, 9);
          }
          break;
        case 'impact': {
          if (e.player) {
            a?.crash(e.strength);
            this.view.cam.addShake(clamp(e.strength * 0.08, 0.1, 0.8));
          }
          break;
        }
        case 'shift':
          a?.shift(e.dir > 0);
          if (e.dir > 0 && this.race.player!.phys.rpmFrac > 0.85 && Math.random() < 0.5) {
            this.race.backfire(this.race.player!);
            a?.backfire();
          }
          break;
        case 'drift':
          hud.drift(e.time);
          if (e.time > 2.2) ann.say('drift', 0, 8);
          break;
      }
    }
  }

  private recordLap = false;

  private result(): RaceResult {
    const r = this.race;
    const me = r.player!;
    const s = this.game.session;
    const standings = r.standings().map((c) => ({
      name: c.isPlayer ? 'YOU' : c.human ? 'RIVAL' : c.spec.name,
      car: c.spec.name,
      num: c.num,
      time: c.finished ? c.finishTime : -1,
      player: c.isPlayer,
      finished: c.finished,
      rival: c.human && !c.isPlayer,
    }));
    if (this.recordLap && !this.online) setBestLap(this.world.def.id, Math.round(r.bestLap * 1000), '---');
    return {
      trackId: this.world.def.id,
      carId: s.carId,
      paint: s.paint,
      manual: s.manual,
      place: me.place,
      total: me.finishTime,
      best: r.bestLap,
      laps: me.lapTimes.slice(),
      continues: r.continues,
      standings,
      recordLap: this.recordLap && !this.online,
      online: this.online,
    };
  }

  render(): void {
    const g = this.game;
    const r = g.renderer;
    const ctx = r.hud;
    const W = r.lowW;
    const H = r.lowH;
    this.view.render();
    const race = this.race;
    const me = race.player!;
    const t = g.time;
    if (race.phase === 'intro') {
      this.drawIntro(ctx, W, H, race.phaseTime);
    } else {
      this.drawRivalTag(ctx, W, H);
      this.view.hud.draw(ctx, W, H, race, me, { manual: me.phys.manual, showGauges: true });
    }
    if (race.phase === 'finished' && this.linked && race.rival && !race.rival.finished && this.finishT > 2.5 && blink(t, 1.5, 0.7))
      headline(ctx, 'WAITING FOR RIVAL TO FINISH', W / 2, H * 0.78, 1, PAL.pink);
    if (this.continueT >= 0) this.drawContinue(ctx, W, H);
    if (this.paused) this.drawPause(ctx, W, H);
    if (g.debug.has('fps')) label(ctx, `${g.fps.toFixed(0)} FPS`, 4, H - 10, '#80ff80');
  }

  private drawIntro(ctx: CanvasRenderingContext2D, W: number, H: number, t: number): void {
    const def = this.world.def;
    const k = clamp(t / 0.4, 0, 1);
    const x = (1 - k) * -W;
    slantBar(ctx, x - 20, H * 0.62, W * 0.8, 44, 'rgba(10,4,40,0.85)', 16);
    slantBar(ctx, x - 20, H * 0.62 + 44, W * 0.8, 3, '#ffd21f', 16);
    headline(ctx, def.name, x + 16, H * 0.62 + 8, 2, PAL.gold, 'left');
    label(ctx, `${def.subtitle}  ${def.laps} LAPS`, x + 16, H * 0.62 + 30, '#8ff0ff');
    stars(ctx, x + 180, H * 0.62 + 29, def.difficulty, 3);
    label(ctx, DIFFICULTY_NAMES[this.game.settings.difficulty], x + 220, H * 0.62 + 30, '#ff9be0');
    if (t > 1.2 && blink(t, 2.5, 0.7)) headline(ctx, 'GET READY!', W / 2, H * 0.25, 3, cyclePal(t, 5));
    if (this.online) {
      headline(ctx, 'ONLINE VS', W / 2, 14, 2, PAL.pink);
      if (this.linked && t > INTRO_TIME && blink(t, 1.5, 0.7)) label(ctx, 'WAITING FOR RIVAL...', W / 2, H * 0.25 + 34, '#ff9be0', 'center');
    }
    const rec = getBestLap(def.id);
    if (rec) label(ctx, `COURSE RECORD ${formatRaceTime(rec.time)}`, W / 2, H - 28, '#ffffff', 'center');
  }

  /** Online: a floating marker over the rival's car so you can tell it from the AI. */
  private drawRivalTag(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    const rv = this.race.rival;
    if (!rv || !this.online) return;
    const cam = this.view.cam.camera;
    const v = TAG.copy(rv.model.root.position);
    v.y += 2.1;
    const dist = v.distanceTo(cam.position);
    if (dist > 160) return;
    v.project(cam);
    if (v.z > 1 || v.z < -1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) return;
    const x = Math.round((v.x * 0.5 + 0.5) * W);
    const y = Math.round((-v.y * 0.5 + 0.5) * H);
    const col = blink(this.game.time, 3, 0.8) ? '#ff5cc8' : '#ffffff';
    label(ctx, 'RIVAL', x, y - 12, col, 'center');
    ctx.fillStyle = '#000';
    ctx.fillRect(x - 4, y - 3, 9, 5);
    ctx.fillStyle = col;
    ctx.fillRect(x - 3, y - 3, 7, 2);
    ctx.fillRect(x - 1, y - 1, 3, 2);
  }

  private drawContinue(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    const g = this.game;
    const t = g.time;
    ctx.fillStyle = 'rgba(0,0,20,0.55)';
    ctx.fillRect(0, 0, W, H);
    headline(ctx, 'CONTINUE?', W / 2, H * 0.22, 4, PAL.ice);
    const n = Math.max(0, Math.floor(this.continueT));
    headline(ctx, `${n}`, W / 2, H * 0.4, 9, n <= 3 ? PAL.red : PAL.gold);
    if (blink(t, 2)) headline(ctx, 'PRESS START', W / 2, H * 0.72, 2, PAL.gold);
  }

  private drawPause(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    const items = this.pauseItems;
    ctx.fillStyle = 'rgba(0,0,24,0.55)';
    ctx.fillRect(0, 0, W, H);
    const pw = 260;
    const ph = 34 + items.length * 18;
    const px = (W - pw) / 2;
    const py = (H - ph) / 2;
    panel(ctx, px, py, pw, ph);
    headline(ctx, 'PAUSE', W / 2, py + 8, 2, PAL.gold);
    items.forEach((it, i) => {
      const y = py + 34 + i * 18;
      const sel = i === this.pauseSel;
      if (sel) {
        ctx.fillStyle = 'rgba(255,60,180,0.35)';
        ctx.fillRect(px + 8, y - 4, pw - 16, 16);
        label(ctx, '▶', px + 14, y, blink(this.game.time, 3) ? '#ffff40' : '#ff9be0');
      }
      label(ctx, it.label(), px + 30, y, sel ? '#ffffff' : '#b8b8e8');
    });
    label(ctx, '▲▼ SELECT  ◀▶ ADJUST  ENTER OK', W / 2, py + ph + 8, '#9a98c8', 'center');
  }
}
