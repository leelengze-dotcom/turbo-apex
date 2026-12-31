import * as THREE from 'three';
import { Announcer } from '../audio/Announcer';
import { AudioSystem } from '../audio/AudioSystem';
import { Music } from '../audio/Music';
import type { Net, NetMsg } from '../net/Net';
import { RetroRenderer } from '../render/RetroRenderer';
import { TRACKS, trackById } from '../track/tracks';
import { World } from '../track/World';
import { Showroom } from '../ui/Showroom';
import { CARS } from '../vehicles/CarSpecs';
import { Input } from './Input';
import { loadSettings, saveSettings, type Settings } from './Settings';

export interface State {
  readonly name: string;
  enter?(): void;
  exit?(): void;
  /** Per-frame update (variable dt). */
  update(dt: number): void;
  /** Draw the frame (3D + HUD). */
  render(): void;
}

export interface Session {
  trackId: string;
  carId: string;
  paint: number;
  manual: boolean;
}

/** Owns the shared systems and runs the active State. */
export class Game {
  readonly renderer: RetroRenderer;
  readonly input: Input;
  readonly settings: Settings;
  audio: AudioSystem | null = null;
  music: Music | null = null;
  readonly announcer: Announcer;
  readonly showroom: Showroom;
  state: State | null = null;
  time = 0;
  frame = 0;
  fps = 60;
  session: Session = { trackId: 'sunshine', carId: 'hayate', paint: 0, manual: false };
  /** Online link while playing VS (null in single player). */
  net: Net | null = null;
  /** The agreed setup of the online race being loaded or run. */
  match: Extract<NetMsg, { k: 'go' }> | null = null;
  /** When true the player's car is driven by the AI (testing aid). */
  autopilot = false;
  /** Testing aid: fixed camera override {x,y,z,lx,ly,lz,fov} for screenshots. */
  debugCam: { x: number; y: number; z: number; lx: number; ly: number; lz: number; fov?: number } | null = null;
  readonly debug: URLSearchParams;
  private worlds = new Map<string, World>();
  private last = 0;
  private fpsAcc = 0;
  private fpsN = 0;
  /** Factory for named states, wired up by main.ts (avoids circular imports). */
  states!: {
    boot(): State;
    attract(page?: string): State;
    select(online?: boolean): State;
    lobby(notice?: string): State;
    race(world: World): State;
    loading(trackId: string, then: (w: World) => State): State;
    results(data: unknown): State;
    gameOver(): State;
    service(): State;
  };

  constructor(canvas: HTMLCanvasElement) {
    this.debug = new URLSearchParams(location.search);
    this.settings = loadSettings();
    this.renderer = new RetroRenderer(canvas, this.settings);
    this.input = new Input(window);
    this.announcer = new Announcer(this.settings, null);
    this.showroom = new Showroom(this.renderer.aspect);
    this.renderer.onResize = () => this.showroom.setAspect(this.renderer.aspect);
    this.input.onFirstGesture = () => this.unlockAudio();
    canvas.focus();
    window.addEventListener('blur', () => this.onBlur());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.onBlur();
    });
  }

  /** Audio can only start after a user gesture. */
  unlockAudio(): void {
    if (!this.audio) {
      try {
        this.audio = new AudioSystem(this.settings);
        this.music = new Music(this.audio);
        this.announcer.setAudio(this.audio);
      } catch (e) {
        console.warn('audio unavailable', e);
        return;
      }
    }
    this.audio.resume();
  }

  private onBlur(): void {
    const s = this.state as State & { autoPause?: () => void };
    s?.autoPause?.();
  }

  saveSettings(): void {
    saveSettings(this.settings);
    this.audio?.applyVolumes();
    this.renderer.resize();
  }

  setState(s: State): void {
    this.state?.exit?.();
    this.state = s;
    this.input.update(0); // swallow edges that started the transition
    s.enter?.();
  }

  playMusic(id: string): void {
    this.music?.play(id);
  }

  stopMusic(fade = 0.5): void {
    this.music?.stop(fade);
  }

  /** Get (or build) the world for a track, keeping at most two cached. */
  world(trackId: string): World {
    let w = this.worlds.get(trackId);
    if (w) {
      // move to most recent
      this.worlds.delete(trackId);
      this.worlds.set(trackId, w);
      return w;
    }
    const t0 = performance.now();
    w = new World(trackById(trackId));
    console.info(`[world] ${trackId} built in ${(performance.now() - t0).toFixed(0)} ms`);
    this.worlds.set(trackId, w);
    while (this.worlds.size > 2) {
      const [k, old] = this.worlds.entries().next().value as [string, World];
      this.worlds.delete(k);
      old.dispose();
    }
    return w;
  }

  hasWorld(trackId: string): boolean {
    return this.worlds.has(trackId);
  }

  toggleFullscreen(): void {
    const el = document.getElementById('cabinet') ?? document.documentElement;
    if (!document.fullscreenElement) void el.requestFullscreen?.().catch(() => undefined);
    else void document.exitFullscreen?.();
  }

  start(): void {
    this.last = performance.now();
    const loop = (now: number) => {
      requestAnimationFrame(loop);
      this.tick(now);
    };
    requestAnimationFrame(loop);
  }

  /** Advance one frame (also callable from tests with an explicit dt). */
  tick(now: number, forcedDt?: number): void {
    const real = Math.max(0, (now - this.last) / 1000);
    const dt = forcedDt ?? Math.min(0.1, real);
    this.last = now;
    this.time += dt;
    this.frame++;
    this.fpsAcc += forcedDt ?? real;
    this.fpsN++;
    if (this.fpsAcc >= 0.5) {
      this.fps = this.fpsN / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsN = 0;
    }
    this.input.update(dt);
    this.net?.update(dt);
    if (this.input.pressed('fullscreen')) this.toggleFullscreen();
    if (this.state) {
      this.state.update(dt);
      this.renderer.clearHud();
      this.state.render();
    }
    this.renderer.present(this.time);
  }
}

export { TRACKS, CARS, THREE };
