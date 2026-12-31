import type { AudioSystem } from './AudioSystem';
import { SONGS, type DrumStyle, type SongDef } from './Songs';

interface Ev {
  inst: string;
  midi: number;
  dur: number; // in steps
  vel: number;
}

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const QUAL: Record<string, number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '7': [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  maj7: [0, 4, 7, 11],
  sus4: [0, 5, 7],
  '5': [0, 7],
  dim: [0, 3, 6],
  add9: [0, 4, 7, 14],
  m9: [0, 3, 7, 10, 14],
  '9': [0, 4, 7, 10, 14],
};

function parseChord(name: string): { root: number; tones: number[] } {
  const m = /^([A-G])([#b]?)(.*)$/.exec(name.trim());
  if (!m) return { root: 0, tones: [0, 4, 7] };
  let root = PC[m[1]];
  if (m[2] === '#') root += 1;
  if (m[2] === 'b') root -= 1;
  root = (root + 12) % 12;
  return { root, tones: QUAL[m[3]] ?? [0, 4, 7] };
}

function noteMidi(tok: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(tok);
  if (!m) return -1;
  let pc = PC[m[1]];
  if (m[2] === '#') pc += 1;
  if (m[2] === 'b') pc -= 1;
  return 12 * (parseInt(m[3], 10) + 1) + pc;
}

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** Compile a song definition into per-step event lists. */
function compile(song: SongDef): { steps: Ev[][]; loopStep: number } {
  const steps: Ev[][] = [];
  let loopStep = 0;
  const push = (i: number, e: Ev) => {
    while (steps.length <= i) steps.push([]);
    steps[i].push(e);
  };
  let base = 0;
  song.form.forEach((secName, fi) => {
    if (fi === (song.loopFrom ?? 0)) loopStep = base;
    const sec = song.sections[secName];
    const bars = sec.chords.split('|').map((b) => b.trim()).filter(Boolean);
    const drums: DrumStyle = sec.drums ?? song.drums;
    const arp = sec.arp ?? song.arp;
    for (let b = 0; b < sec.bars; b++) {
      const bar = bars[b % bars.length].split(/\s+/);
      const bs = base + b * 16;
      const halves = bar.length > 1;
      bar.forEach((chName, hi) => {
        const ch = parseChord(chName);
        const off = halves ? hi * 8 : 0;
        const len = halves ? 8 : 16;
        const root = 36 + ch.root + (ch.root > 7 ? -12 : 0);
        // ---------------- bass
        const bp: [number, number, number, number][] = []; // step, interval, dur, vel
        switch (song.bass) {
          case 'octave':
            for (let s = 0; s < len; s += 2) bp.push([s, s % 4 === 2 ? 12 : 0, 1.6, s % 4 === 0 ? 1 : 0.8]);
            break;
          case 'funk':
            for (const [s, iv, d] of [
              [0, 0, 2],
              [3, 12, 1],
              [6, 0, 1],
              [8, 0, 2],
              [10, 7, 1],
              [11, 12, 1],
              [14, 10, 2],
            ] as const)
              if (s < len) bp.push([s, iv, d, s % 8 === 0 ? 1 : 0.8]);
            break;
          case 'walk':
            for (let s = 0; s < len; s += 4) bp.push([s, [0, ch.tones[1] ?? 4, 7, 9][(s / 4) % 4], 3.5, 0.9]);
            break;
          case 'root':
            bp.push([0, 0, len - 0.5, 0.9]);
            break;
          default:
            for (let s = 0; s < len; s += 2) bp.push([s, s === 12 ? 7 : s === 14 ? 12 : 0, 1.7, s % 8 === 0 ? 1 : 0.75]);
        }
        for (const [s, iv, d, v] of bp) push(bs + off + s, { inst: 'bass', midi: root + iv, dur: d, vel: v });
        // ---------------- harmony
        const tones = ch.tones.map((t) => 60 + ch.root + t - (ch.root > 4 ? 12 : 0));
        switch (arp) {
          case 'stab':
            for (const s of [2, 6, 10, 14]) if (s < len) for (const n of tones.slice(0, 3)) push(bs + off + s, { inst: 'stab', midi: n, dur: 1.5, vel: 0.7 });
            break;
          case 'up': {
            const seq = [...tones, ...tones.map((t) => t + 12)];
            for (let s = 0; s < len; s++) push(bs + off + s, { inst: 'arp', midi: seq[s % seq.length], dur: 0.9, vel: s % 4 === 0 ? 1 : 0.7 });
            break;
          }
          case 'pad':
            for (const n of tones) push(bs + off, { inst: 'pad', midi: n, dur: len - 0.3, vel: 0.6 });
            break;
          case 'power':
            for (let s = 0; s < len; s += 2) {
              const acc = s % 8 === 0;
              for (const iv of [0, 7, 12]) push(bs + off + s, { inst: 'power', midi: 48 + ch.root + iv - (ch.root > 6 ? 12 : 0), dur: acc ? 1.8 : 1, vel: acc ? 1 : 0.6 });
            }
            break;
          case 'ep':
            for (const [s, d] of [
              [0, 3],
              [6, 2],
              [10, 4],
            ] as const)
              if (s < len) for (const n of tones) push(bs + off + s, { inst: 'ep', midi: n, dur: d, vel: 0.65 });
            break;
        }
      });
      // ---------------- drums
      const fill = sec.fill !== false && b === sec.bars - 1;
      const D = (s: number, inst: string, vel = 1) => push(bs + s, { inst, midi: 0, dur: 1, vel });
      if (b === 0) D(0, 'crash', 0.9);
      for (let s = 0; s < 16; s++) {
        if (fill && s >= 12) {
          D(s, s % 2 === 0 ? 'snare' : 'tom', 0.6 + (s - 12) * 0.12);
          if (s === 12) D(s, 'kick');
          continue;
        }
        switch (drums) {
          case 'euro':
            if (s % 4 === 0) D(s, 'kick');
            if (s === 4 || s === 12) D(s, 'snare');
            if (s % 4 === 2) D(s, 'ohat', 0.6);
            else D(s, 'hat', 0.35);
            break;
          case 'funk':
            if (s === 0 || s === 3 || s === 8 || s === 10) D(s, 'kick', s === 0 ? 1 : 0.8);
            if (s === 4 || s === 12) D(s, 'snare');
            if (s === 7 || s === 15) D(s, 'snare', 0.25);
            D(s, 'hat', s % 2 === 0 ? 0.5 : 0.25);
            break;
          case 'shuffle':
            if (s === 0 || s === 8 || s === 11) D(s, 'kick', 0.9);
            if (s === 4 || s === 12) D(s, 'snare', 0.8);
            if (s % 4 === 0 || s % 4 === 3) D(s, 'hat', 0.4);
            break;
          case 'half':
            if (s === 0 || s === 10) D(s, 'kick');
            if (s === 8) D(s, 'snare');
            if (s % 2 === 0) D(s, 'hat', 0.4);
            break;
          default: // rock
            if (s === 0 || s === 8 || s === 10) D(s, 'kick');
            if (s === 4 || s === 12) D(s, 'snare');
            if (s % 2 === 0) D(s, 'hat', s % 4 === 0 ? 0.55 : 0.35);
        }
      }
    }
    // ---------------- lead
    const toks = sec.lead.split(/\s+/).filter((t) => t && t !== '|');
    let st = base;
    for (const tk of toks) {
      const [n, d] = tk.split(':');
      const dur = parseFloat(d ?? '2');
      if (n !== '-') {
        const midi = noteMidi(n);
        if (midi > 0) push(st, { inst: 'lead', midi, dur, vel: 1 });
      }
      st += dur;
    }
    const expect = base + sec.bars * 16;
    if (st !== expect && sec.lead.trim()) console.warn(`[music] section ${secName}: lead ${st - base} steps, expected ${sec.bars * 16}`);
    base = expect;
  });
  while (steps.length < base) steps.push([]);
  return { steps, loopStep };
}

/** Lookahead step sequencer. */
export class Music {
  private steps: Ev[][] = [];
  private loopStep = 0;
  private stepIdx = 0;
  private nextTime = 0;
  private stepDur = 0.1;
  private swing = 0;
  private timer: number | null = null;
  private out: GainNode | null = null;
  private delay: DelayNode | null = null;
  private song: SongDef | null = null;
  current = '';

  constructor(private audio: AudioSystem) {}

  play(id: string, fade = 0.3): void {
    if (this.current === id && this.timer !== null) return;
    this.stop(0.25);
    const song = SONGS[id];
    if (!song) return;
    const ctx = this.audio.ctx;
    this.song = song;
    this.current = id;
    const c = compile(song);
    this.steps = c.steps;
    this.loopStep = c.loopStep;
    this.stepIdx = 0;
    this.stepDur = 60 / song.bpm / 4;
    this.swing = song.swing ?? 0;
    this.out = ctx.createGain();
    this.out.gain.setValueAtTime(0.0001, ctx.currentTime);
    this.out.gain.exponentialRampToValueAtTime(1, ctx.currentTime + fade + 0.01);
    this.out.connect(this.audio.music);
    // echo for leads
    this.delay = ctx.createDelay(1);
    this.delay.delayTime.value = this.stepDur * 3;
    const fb = ctx.createGain();
    fb.gain.value = 0.28;
    const dl = ctx.createGain();
    dl.gain.value = 0.22;
    this.delay.connect(fb).connect(this.delay);
    this.delay.connect(dl).connect(this.out);
    this.nextTime = ctx.currentTime + 0.08;
    this.timer = window.setInterval(() => this.tick(), 25);
    this.tick();
  }

  stop(fade = 0.4): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.out) {
      const o = this.out;
      const t = this.audio.ctx.currentTime;
      o.gain.cancelScheduledValues(t);
      o.gain.setValueAtTime(o.gain.value, t);
      o.gain.linearRampToValueAtTime(0.0001, t + fade);
      setTimeout(() => o.disconnect(), fade * 1000 + 600);
    }
    this.out = null;
    this.current = '';
  }

  private tick(): void {
    const ctx = this.audio.ctx;
    if (!this.out || ctx.state !== 'running') {
      this.nextTime = ctx.currentTime + 0.05;
      return;
    }
    while (this.nextTime < ctx.currentTime + 0.14) {
      let t = this.nextTime;
      if (this.swing && this.stepIdx % 2 === 1) t += this.stepDur * this.swing;
      for (const e of this.steps[this.stepIdx] ?? []) this.voice(e, t);
      this.nextTime += this.stepDur;
      this.stepIdx++;
      if (this.stepIdx >= this.steps.length) this.stepIdx = this.loopStep;
    }
  }

  // ----------------------------------------------------------- instruments
  private voice(e: Ev, t: number): void {
    const ctx = this.audio.ctx;
    const out = this.out!;
    const dur = e.dur * this.stepDur;
    const song = this.song!;
    switch (e.inst) {
      case 'kick': {
        const o = ctx.createOscillator();
        o.frequency.setValueAtTime(150, t);
        o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.9 * e.vel, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.35);
        break;
      }
      case 'snare':
      case 'tom': {
        if (e.inst === 'snare') {
          const n = this.audio.noiseSource(false, false);
          const f = ctx.createBiquadFilter();
          f.type = 'highpass';
          f.frequency.value = 1300;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.42 * e.vel, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
          n.connect(f).connect(g).connect(out);
          g.connect(this.audio.reverbIn);
          n.start(t, Math.random());
          n.stop(t + 0.17);
        }
        const o = ctx.createOscillator();
        o.type = 'triangle';
        const f0 = e.inst === 'tom' ? 220 : 190;
        o.frequency.setValueAtTime(f0, t);
        o.frequency.exponentialRampToValueAtTime(f0 * 0.55, t + 0.15);
        const g2 = ctx.createGain();
        g2.gain.setValueAtTime((e.inst === 'tom' ? 0.5 : 0.3) * e.vel, t);
        g2.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
        o.connect(g2).connect(out);
        o.start(t);
        o.stop(t + 0.18);
        break;
      }
      case 'hat':
      case 'ohat':
      case 'crash': {
        const n = this.audio.noiseSource(false, false);
        const f = ctx.createBiquadFilter();
        f.type = 'highpass';
        f.frequency.value = e.inst === 'crash' ? 3500 : 7000;
        const d = e.inst === 'hat' ? 0.035 : e.inst === 'ohat' ? 0.15 : 1.3;
        const v = e.inst === 'crash' ? 0.22 : 0.2;
        const g = ctx.createGain();
        g.gain.setValueAtTime(v * e.vel, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + d);
        n.connect(f).connect(g).connect(out);
        if (e.inst === 'crash') g.connect(this.audio.reverbIn);
        n.start(t, Math.random());
        n.stop(t + d + 0.02);
        break;
      }
      case 'bass': {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = mtof(e.midi);
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.Q.value = 5;
        f.frequency.setValueAtTime(2000, t);
        f.frequency.exponentialRampToValueAtTime(380, t + 0.12);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.32 * e.vel, t + 0.005);
        g.gain.setTargetAtTime(0.2 * e.vel, t + 0.03, 0.08);
        g.gain.setTargetAtTime(0.0001, t + dur, 0.02);
        o.connect(f).connect(g).connect(out);
        o.start(t);
        o.stop(t + dur + 0.15);
        break;
      }
      case 'stab':
      case 'arp': {
        const o = ctx.createOscillator();
        o.type = e.inst === 'arp' ? 'square' : 'sawtooth';
        o.frequency.value = mtof(e.midi);
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.setValueAtTime(e.inst === 'arp' ? 2600 : 3200, t);
        f.frequency.exponentialRampToValueAtTime(700, t + 0.15);
        const g = ctx.createGain();
        const v = (e.inst === 'arp' ? 0.055 : 0.06) * e.vel;
        g.gain.setValueAtTime(v, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + Math.max(0.08, dur));
        o.connect(f).connect(g).connect(out);
        o.start(t);
        o.stop(t + dur + 0.1);
        break;
      }
      case 'pad': {
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.035 * e.vel, t + 0.25);
        g.gain.setTargetAtTime(0.0001, t + dur, 0.15);
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = 1500;
        for (const det of [-9, 9]) {
          const o = ctx.createOscillator();
          o.type = 'sawtooth';
          o.frequency.value = mtof(e.midi);
          o.detune.value = det;
          o.connect(f);
          o.start(t);
          o.stop(t + dur + 0.8);
        }
        f.connect(g).connect(out);
        break;
      }
      case 'power': {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = mtof(e.midi);
        const sh = ctx.createWaveShaper();
        sh.curve = POWER_CURVE;
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = 2200;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.045 * e.vel, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.05);
        o.connect(sh).connect(f).connect(g).connect(out);
        o.start(t);
        o.stop(t + dur + 0.1);
        break;
      }
      case 'ep': {
        // two-operator FM electric piano
        const c = ctx.createOscillator();
        const m = ctx.createOscillator();
        const fr = mtof(e.midi);
        c.frequency.value = fr;
        m.frequency.value = fr * 2;
        const mg = ctx.createGain();
        mg.gain.setValueAtTime(fr * 1.6, t);
        mg.gain.exponentialRampToValueAtTime(fr * 0.2, t + 0.5);
        m.connect(mg).connect(c.frequency);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.06 * e.vel, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + Math.max(0.3, dur) + 0.4);
        c.connect(g).connect(out);
        c.start(t);
        m.start(t);
        c.stop(t + dur + 0.6);
        m.stop(t + dur + 0.6);
        break;
      }
      case 'lead':
        this.lead(e, t, dur, song.lead, song.leadVol ?? 1);
        break;
    }
  }

  private lead(e: Ev, t: number, dur: number, inst: string, vol: number): void {
    const ctx = this.audio.ctx;
    const out = this.out!;
    const fr = mtof(e.midi);
    const g = ctx.createGain();
    const peak = 0.1 * vol;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + (inst === 'brass' ? 0.04 : 0.006));
    g.gain.setTargetAtTime(peak * (inst === 'bell' ? 0.15 : 0.72), t + 0.04, inst === 'bell' ? 0.25 : 0.12);
    g.gain.setTargetAtTime(0.0001, t + dur * 0.96, 0.04);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 1.5;
    const oscs: OscillatorNode[] = [];
    const mk = (type: OscillatorType, mult: number, det: number) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = fr * mult;
      o.detune.value = det;
      oscs.push(o);
      return o;
    };
    let src: AudioNode;
    switch (inst) {
      case 'guitar': {
        const mix = ctx.createGain();
        mk('sawtooth', 1, -7).connect(mix);
        mk('sawtooth', 1, 7).connect(mix);
        mk('square', 0.5, 0).connect(mix);
        const sh = ctx.createWaveShaper();
        sh.curve = LEAD_CURVE;
        mix.gain.value = 0.6;
        mix.connect(sh);
        src = sh;
        f.frequency.value = 3400;
        break;
      }
      case 'square':
        {
          const mix = ctx.createGain();
          mk('square', 1, -5).connect(mix);
          mk('square', 1, 5).connect(mix);
          mix.gain.value = 0.55;
          src = mix;
          f.frequency.value = 3000;
        }
        break;
      case 'brass':
        {
          const mix = ctx.createGain();
          mk('sawtooth', 1, -6).connect(mix);
          mk('sawtooth', 1, 6).connect(mix);
          mix.gain.value = 0.6;
          src = mix;
          f.frequency.setValueAtTime(700, t);
          f.frequency.linearRampToValueAtTime(2800, t + 0.07);
          f.frequency.setTargetAtTime(1900, t + 0.1, 0.2);
        }
        break;
      case 'bell': {
        const c = mk('sine', 1, 0);
        const m = ctx.createOscillator();
        m.frequency.value = fr * 3.5;
        const mg = ctx.createGain();
        mg.gain.setValueAtTime(fr * 2.2, t);
        mg.gain.exponentialRampToValueAtTime(fr * 0.15, t + 0.6);
        m.connect(mg).connect(c.frequency);
        oscs.push(m);
        src = c;
        f.frequency.value = 6000;
        break;
      }
      default: {
        const mix = ctx.createGain();
        mk('sawtooth', 1, -10).connect(mix);
        mk('sawtooth', 1, 10).connect(mix);
        mk('sawtooth', 2, 0).connect(mix);
        mix.gain.value = 0.45;
        src = mix;
        f.frequency.setValueAtTime(4200, t);
        f.frequency.setTargetAtTime(2600, t + 0.05, 0.2);
      }
    }
    // vibrato after onset
    if (inst !== 'bell' && dur > 0.25) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5.6;
      const lg = ctx.createGain();
      lg.gain.setValueAtTime(0, t);
      lg.gain.linearRampToValueAtTime(14, t + Math.min(dur, 0.45));
      lfo.connect(lg);
      for (const o of oscs) lg.connect(o.detune);
      lfo.start(t);
      lfo.stop(t + dur + 0.3);
    }
    if (inst === 'guitar') for (const o of oscs) o.detune.setValueAtTime(o.detune.value - 60, t), o.detune.linearRampToValueAtTime(o.detune.value, t + 0.05);
    src.connect(f).connect(g).connect(out);
    g.connect(this.delay!);
    for (const o of oscs) {
      o.start(t);
      o.stop(t + dur + 0.4);
    }
  }
}

function curve(k: number): Float32Array<ArrayBuffer> {
  const n = 512;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return c;
}
const LEAD_CURVE = curve(18);
const POWER_CURVE = curve(30);
