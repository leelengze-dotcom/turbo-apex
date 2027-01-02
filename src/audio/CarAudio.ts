import type { EngineSound } from '../vehicles/CarSpecs';
import type { AudioSystem } from './AudioSystem';

export interface CarAudioParams {
  rpm: number;
  rpmFrac: number;
  throttle: number;
  speed: number;
  skid: number;
  offroad: number;
  scrape: number;
  /** Nearest opponent, or null. */
  opp: { rpm: number; cyl: number; dist: number; closing: number; pan: number } | null;
  crowd: number;
  paused: boolean;
}

function distortionCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 1024;
  const c = new Float32Array(n);
  const k = amount * 60 + 1;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return c;
}

/**
 * Pitch of the engine voice. The true firing frequency climbs to 400-900 Hz at redline, which a
 * synth voice renders as a thin whine; compress the top end so high revs sound full, not shrill.
 */
export function enginePitch(rpm: number, cyl: number): number {
  const firing = ((rpm / 60) * cyl) / 2;
  return Math.max(20, (firing * 1400) / (1400 + firing));
}

/** All looping sounds of the player's car and its surroundings. */
export class CarAudio {
  private out: GainNode;
  private nodes: AudioScheduledSourceNode[] = [];
  private e1: OscillatorNode;
  private e2: OscillatorNode;
  private e3: OscillatorNode;
  private eFilter: BiquadFilterNode;
  private eDrive: GainNode;
  private eGain: GainNode;
  private lfo: OscillatorNode;
  private lfoGain: GainNode;
  private skidGain: GainNode;
  private skidOsc: OscillatorNode;
  private windGain: GainNode;
  private windFilter: BiquadFilterNode;
  private roughGain: GainNode;
  private scrapeGain: GainNode;
  private crowdGain: GainNode;
  private oppOsc: OscillatorNode;
  private oppGain: GainNode;
  private oppPan: StereoPannerNode;
  private oppFilter: BiquadFilterNode;
  private stopped = false;

  constructor(
    private audio: AudioSystem,
    private eng: EngineSound,
  ) {
    const ctx = audio.ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(audio.sfx);
    const t = ctx.currentTime;
    this.out.gain.setTargetAtTime(1, t, 0.3);

    // ---------------------------------------------------- engine
    const mix = ctx.createGain();
    this.e1 = ctx.createOscillator();
    this.e1.type = 'sawtooth';
    this.e2 = ctx.createOscillator();
    // the sub-octave gives body; a square wave here made the whole engine buzz
    this.e2.type = 'triangle';
    this.e3 = ctx.createOscillator();
    this.e3.type = 'sawtooth';
    const g1 = ctx.createGain();
    g1.gain.value = 0.5;
    const g2 = ctx.createGain();
    g2.gain.value = 0.42;
    const g3 = ctx.createGain();
    g3.gain.value = 0.07;
    this.e1.connect(g1).connect(mix);
    this.e2.connect(g2).connect(mix);
    this.e3.connect(g3).connect(mix);
    // slow pitch wander so a steady cruise at top speed is not a frozen drone
    const wander = ctx.createOscillator();
    wander.frequency.value = 0.9;
    const wander2 = ctx.createOscillator();
    wander2.frequency.value = 3.7;
    const wanderG = ctx.createGain();
    wanderG.gain.value = 7; // cents
    const wander2G = ctx.createGain();
    wander2G.gain.value = 3;
    wander.connect(wanderG);
    wander2.connect(wander2G);
    for (const o of [this.e1, this.e2, this.e3]) {
      wanderG.connect(o.detune);
      wander2G.connect(o.detune);
    }
    this.eDrive = ctx.createGain();
    this.eDrive.gain.value = 1;
    const shaper = ctx.createWaveShaper();
    shaper.curve = distortionCurve(eng.grit);
    shaper.oversample = '2x';
    this.eFilter = ctx.createBiquadFilter();
    this.eFilter.type = 'lowpass';
    // low resonance: a sharp peak sweeping with the revs sounded nasal
    this.eFilter.Q.value = 0.9;
    const am = ctx.createGain();
    am.gain.value = 1;
    this.lfo = ctx.createOscillator();
    this.lfo.type = 'sine';
    this.lfoGain = ctx.createGain();
    this.lfoGain.gain.value = 0.25 * eng.grit;
    this.lfo.connect(this.lfoGain).connect(am.gain);
    this.eGain = ctx.createGain();
    this.eGain.gain.value = 0.0;
    mix.connect(this.eDrive).connect(shaper).connect(this.eFilter).connect(am).connect(this.eGain).connect(this.out);

    // ---------------------------------------------------- skid screech
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    const sn = audio.noiseSource();
    const sf = ctx.createBiquadFilter();
    sf.type = 'bandpass';
    sf.frequency.value = 1150;
    sf.Q.value = 6;
    sn.connect(sf).connect(this.skidGain);
    this.skidOsc = ctx.createOscillator();
    this.skidOsc.type = 'square';
    this.skidOsc.frequency.value = 760;
    const vib = ctx.createOscillator();
    vib.frequency.value = 9;
    const vibG = ctx.createGain();
    vibG.gain.value = 40;
    vib.connect(vibG).connect(this.skidOsc.frequency);
    const so = ctx.createGain();
    so.gain.value = 0.06;
    const sof = ctx.createBiquadFilter();
    sof.type = 'bandpass';
    sof.frequency.value = 900;
    sof.Q.value = 3;
    this.skidOsc.connect(so).connect(sof).connect(this.skidGain);
    this.skidGain.connect(this.out);

    // ---------------------------------------------------- wind
    const wn = audio.noiseSource();
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.Q.value = 0.8;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    wn.connect(this.windFilter).connect(this.windGain).connect(this.out);

    // ---------------------------------------------------- off-road rumble
    const rn = audio.noiseSource();
    const rf = ctx.createBiquadFilter();
    rf.type = 'lowpass';
    rf.frequency.value = 220;
    this.roughGain = ctx.createGain();
    this.roughGain.gain.value = 0;
    rn.connect(rf).connect(this.roughGain).connect(this.out);

    // ---------------------------------------------------- wall scrape
    const scn = audio.noiseSource();
    const scf = ctx.createBiquadFilter();
    scf.type = 'bandpass';
    scf.frequency.value = 3200;
    scf.Q.value = 2.5;
    this.scrapeGain = ctx.createGain();
    this.scrapeGain.gain.value = 0;
    scn.connect(scf).connect(this.scrapeGain).connect(this.out);

    // ---------------------------------------------------- crowd
    const cn = audio.noiseSource(true);
    const cf = ctx.createBiquadFilter();
    cf.type = 'bandpass';
    cf.frequency.value = 950;
    cf.Q.value = 0.6;
    this.crowdGain = ctx.createGain();
    this.crowdGain.gain.value = 0;
    cn.connect(cf).connect(this.crowdGain).connect(this.out);

    // ---------------------------------------------------- opponent engine
    this.oppOsc = ctx.createOscillator();
    this.oppOsc.type = 'sawtooth';
    this.oppFilter = ctx.createBiquadFilter();
    this.oppFilter.type = 'lowpass';
    this.oppFilter.frequency.value = 1400;
    this.oppPan = ctx.createStereoPanner();
    this.oppGain = ctx.createGain();
    this.oppGain.gain.value = 0;
    this.oppOsc.connect(this.oppFilter).connect(this.oppGain).connect(this.oppPan).connect(this.out);

    for (const n of [this.e1, this.e2, this.e3, wander, wander2, this.lfo, sn, this.skidOsc, vib, wn, rn, scn, cn, this.oppOsc]) {
      n.start();
      this.nodes.push(n);
    }
  }

  update(p: CarAudioParams): void {
    if (this.stopped) return;
    const ctx = this.audio.ctx;
    const t = ctx.currentTime;
    const k = 0.03;
    const eng = this.eng;
    const f0 = enginePitch(p.rpm, eng.cyl);
    // 0 at idle .. 1 at redline
    const n = Math.min(1, Math.max(0, (p.rpm - eng.idle) / (eng.redline - eng.idle)));
    this.e1.frequency.setTargetAtTime(f0, t, 0.02);
    this.e2.frequency.setTargetAtTime(f0 * 0.5, t, 0.02);
    this.e3.frequency.setTargetAtTime(f0 * 2.01, t, 0.02);
    this.lfo.frequency.setTargetAtTime(f0 / 4, t, 0.05);
    // growl (AM roughness) and distortion ease off as revs climb, where they turn into a rasp
    this.lfoGain.gain.setTargetAtTime(0.25 * eng.grit * (1 - 0.55 * n), t, 0.05);
    this.eDrive.gain.setTargetAtTime(1 - 0.4 * n, t, 0.05);
    const cutoff = Math.min(3800, 260 + (800 + 3000 * eng.tone) * (0.35 + 0.65 * p.throttle) * (0.5 + 0.55 * n));
    this.eFilter.frequency.setTargetAtTime(cutoff, t, k);
    this.eGain.gain.setTargetAtTime(p.paused ? 0 : (0.17 + 0.11 * p.throttle) * (1 - 0.18 * n), t, k);
    this.skidGain.gain.setTargetAtTime(p.paused ? 0 : Math.min(1, p.skid) * 0.32, t, 0.04);
    this.skidOsc.frequency.setTargetAtTime(700 + Math.min(1, p.skid) * 120 + p.speed * 1.5, t, 0.05);
    const sp = Math.min(1, p.speed / 90);
    this.windFilter.frequency.setTargetAtTime(300 + p.speed * 14, t, 0.1);
    this.windGain.gain.setTargetAtTime(p.paused ? 0 : sp * sp * 0.16, t, 0.1);
    this.roughGain.gain.setTargetAtTime(p.paused ? 0 : p.offroad * Math.min(1, p.speed / 15) * 0.5, t, 0.05);
    this.scrapeGain.gain.setTargetAtTime(p.paused ? 0 : p.scrape * 0.3, t, 0.03);
    this.crowdGain.gain.setTargetAtTime(p.paused ? 0 : p.crowd * 0.16, t, 0.3);
    if (p.opp && !p.paused) {
      const doppler = 343 / Math.max(200, 343 - p.opp.closing);
      const of = enginePitch(p.opp.rpm, p.opp.cyl);
      this.oppOsc.frequency.setTargetAtTime(of * doppler, t, 0.05);
      this.oppGain.gain.setTargetAtTime(Math.min(0.12, 2.2 / Math.max(6, p.opp.dist)), t, 0.06);
      this.oppPan.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, p.opp.pan)), t, 0.06);
    } else this.oppGain.gain.setTargetAtTime(0, t, 0.1);
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    const t = this.audio.ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, 0.08);
    for (const n of this.nodes) n.stop(t + 0.5);
    setTimeout(() => this.out.disconnect(), 800);
  }
}
