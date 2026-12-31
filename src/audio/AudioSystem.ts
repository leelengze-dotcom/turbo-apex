import type { Settings } from '../core/Settings';

/**
 * Web Audio graph: master <- (music, sfx, ambience), plus a shared reverb send.
 * Everything is synthesised; no audio files are used.
 */
export class AudioSystem {
  readonly ctx: AudioContext;
  readonly master: GainNode;
  readonly music: GainNode;
  readonly sfx: GainNode;
  readonly reverb: ConvolverNode;
  readonly reverbIn: GainNode;
  readonly noise: AudioBuffer;
  readonly pink: AudioBuffer;
  private duckGain: GainNode;
  muted = false;

  constructor(private settings: Settings) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AC({ latencyHint: 'interactive' });
    const ctx = this.ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(comp);
    comp.connect(ctx.destination);
    this.duckGain = ctx.createGain();
    this.duckGain.connect(this.master);
    this.music = ctx.createGain();
    this.music.connect(this.duckGain);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    // reverb
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(1.6, 2.6);
    this.reverbIn = ctx.createGain();
    this.reverbIn.gain.value = 1;
    this.reverbIn.connect(this.reverb);
    const rvOut = ctx.createGain();
    rvOut.gain.value = 0.32;
    this.reverb.connect(rvOut);
    rvOut.connect(this.master);
    // noise buffers
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.pink = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const p = this.pink.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < p.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      p[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18;
    }
    this.applyVolumes();
  }

  private makeImpulse(seconds: number, decay: number): AudioBuffer {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = buf.getChannelData(c);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  get now(): number {
    return this.ctx.currentTime;
  }

  resume(): void {
    if (this.ctx.state !== 'running') void this.ctx.resume();
  }

  get running(): boolean {
    return this.ctx.state === 'running';
  }

  applyVolumes(): void {
    const t = this.ctx.currentTime;
    this.music.gain.setTargetAtTime((this.settings.music / 10) * 0.55, t, 0.05);
    this.sfx.gain.setTargetAtTime((this.settings.sfx / 10) * 0.9, t, 0.05);
  }

  /** Briefly lower the music (e.g. under the announcer). */
  duck(amount = 0.45, seconds = 1.3): void {
    const t = this.ctx.currentTime;
    const g = this.duckGain.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(amount, t + 0.08);
    g.setValueAtTime(amount, t + seconds);
    g.linearRampToValueAtTime(1, t + seconds + 0.4);
  }

  noiseSource(pink = false, loop = true): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = pink ? this.pink : this.noise;
    s.loop = loop;
    return s;
  }

  // ------------------------------------------------------------ one-shot SFX
  private tone(type: OscillatorType, freq: number, t: number, dur: number, vol: number, dest: AudioNode = this.sfx, glideTo?: number): void {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noiseHit(t: number, dur: number, vol: number, filter: BiquadFilterType, freq: number, q = 1, dest: AudioNode = this.sfx): void {
    const ctx = this.ctx;
    const s = this.noiseSource(false, false);
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(dest);
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.02);
  }

  cursor(): void {
    this.tone('square', 880, this.now, 0.05, 0.12);
  }

  confirm(): void {
    const t = this.now;
    [1046.5, 1318.5, 1568, 2093].forEach((f, i) => this.tone('square', f, t + i * 0.045, 0.12, 0.14));
  }

  cancel(): void {
    const t = this.now;
    this.tone('square', 660, t, 0.07, 0.13);
    this.tone('square', 440, t + 0.07, 0.12, 0.13);
  }

  beep(go = false): void {
    const t = this.now;
    if (go) {
      this.tone('square', 880, t, 0.8, 0.25);
      this.tone('square', 1760, t, 0.8, 0.1);
    } else this.tone('square', 440, t, 0.32, 0.25);
  }

  tick(): void {
    this.tone('square', 1760, this.now, 0.04, 0.08);
  }

  shift(up: boolean): void {
    const t = this.now;
    this.noiseHit(t, 0.06, 0.25, 'bandpass', up ? 1800 : 1200, 2);
    this.tone('sine', up ? 110 : 90, t, 0.09, 0.35, this.sfx, 60);
  }

  crash(strength: number): void {
    const t = this.now;
    const v = Math.min(1, 0.25 + strength * 0.08);
    this.noiseHit(t, 0.35, v * 0.7, 'lowpass', 900, 0.8);
    this.noiseHit(t, 0.12, v * 0.4, 'bandpass', 2600, 3);
    this.tone('sine', 70, t, 0.25, v * 0.8, this.sfx, 40);
  }

  backfire(): void {
    const t = this.now;
    this.noiseHit(t, 0.09, 0.35, 'lowpass', 1400, 1);
    this.tone('square', 80, t, 0.06, 0.2, this.sfx, 50);
  }

  checkpoint(): void {
    const t = this.now;
    [1568, 2093, 1568, 2093].forEach((f, i) => this.tone('square', f, t + i * 0.09, 0.16, 0.13));
  }

  extend(): void {
    const t = this.now;
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => this.tone('square', f, t + i * 0.055, 0.18, 0.12));
  }

  fanfare(): void {
    const t = this.now;
    const notes: [number, number, number][] = [
      [523.25, 0, 0.14],
      [659.25, 0.14, 0.14],
      [783.99, 0.28, 0.14],
      [1046.5, 0.42, 0.5],
      [987.77, 0.95, 0.14],
      [1046.5, 1.1, 0.9],
    ];
    for (const [f, dt, d] of notes) {
      this.tone('sawtooth', f, t + dt, d, 0.12);
      this.tone('square', f / 2, t + dt, d, 0.08);
    }
  }

  gameOverJingle(): void {
    const t = this.now;
    [783.99, 739.99, 698.46, 659.25].forEach((f, i) => this.tone('square', f, t + i * 0.32, 0.32, 0.14));
    this.tone('square', 523.25, t + 1.3, 1.2, 0.14);
    this.tone('triangle', 130.8, t + 1.3, 1.2, 0.3);
  }

  whoosh(): void {
    const t = this.now;
    const ctx = this.ctx;
    const s = this.noiseSource(false, false);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.5;
    f.frequency.setValueAtTime(400, t);
    f.frequency.exponentialRampToValueAtTime(2400, t + 0.25);
    f.frequency.exponentialRampToValueAtTime(500, t + 0.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.25, t + 0.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
    s.connect(f);
    f.connect(g);
    g.connect(this.sfx);
    s.start(t);
    s.stop(t + 0.7);
  }

  /** Crowd roar swell (cheer). */
  cheer(vol = 0.35, dur = 2.5): void {
    const t = this.now;
    const ctx = this.ctx;
    const s = this.noiseSource(true, false);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1100;
    f.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.4);
    g.gain.setTargetAtTime(0.0001, t + dur * 0.5, dur * 0.25);
    s.connect(f);
    f.connect(g);
    g.connect(this.sfx);
    g.connect(this.reverbIn);
    s.start(t, Math.random());
    s.stop(t + dur + 0.5);
    // whistles
    for (let k = 0; k < 3; k++) {
      const st = t + 0.2 + Math.random() * dur * 0.5;
      this.tone('sine', 2200 + Math.random() * 900, st, 0.25, 0.03, this.sfx, 1800 + Math.random() * 600);
    }
  }
}
