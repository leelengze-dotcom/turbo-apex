import type { Settings } from '../core/Settings';
import type { AudioSystem } from './AudioSystem';

/**
 * Enthusiastic arcade announcer using the browser's speech synthesiser.
 * Lines are original. A short synth "stinger" accompanies big calls so the
 * moment still lands when no voice is installed.
 */
export const LINES = {
  welcome: ['Welcome to Turbo Apex!', 'Turbo Apex! Ninety eight!'],
  chooseCourse: ['Choose your course!'],
  chooseCar: ['Choose your machine!'],
  chooseGear: ['Automatic or manual?'],
  ready: ['Get ready!', 'Here we go!'],
  three: ['Three!'],
  two: ['Two!'],
  one: ['One!'],
  go: ['Go!', 'Go go go!'],
  greatStart: ['Great start!', 'Rocket start!'],
  checkpoint: ['Checkpoint!', 'Extended time!', 'Time extended!'],
  finalLap: ['Final lap!', 'Last lap! Push it!'],
  hurry: ['Hurry up!', 'Time is running out!'],
  drift: ['Nice drift!', 'Beautiful!', 'What a slide!', 'Awesome!'],
  overtake: ['Nice pass!', 'Overtake!', 'Move it!'],
  first: ['You\'re in the lead!', 'Number one!'],
  wrongWay: ['Wrong way!'],
  finishWin: ['Congratulations! You win!', 'Fantastic! Winner!'],
  finish: ['Goal!', 'Finish!'],
  record: ['New record!'],
  timeUp: ['Time over!'],
  continue: ['Continue?'],
  gameOver: ['Game over!'],
  thanks: ['Thank you for playing!'],
  enterName: ['Enter your name!'],
  sunshine: ['Sunshine Speedway!'],
  emerald: ['Emerald Coast!'],
  midnight: ['Midnight Summit!'],
} as const;

export type LineKey = keyof typeof LINES;

export class Announcer {
  private voice: SpeechSynthesisVoice | null = null;
  private lastSaid = new Map<string, number>();
  private busyUntil = 0;
  readonly available: boolean;

  constructor(
    private settings: Settings,
    private audio: AudioSystem | null,
  ) {
    this.available = typeof window !== 'undefined' && 'speechSynthesis' in window;
    if (this.available) {
      this.pickVoice();
      window.speechSynthesis.addEventListener?.('voiceschanged', () => this.pickVoice());
    }
  }

  setAudio(a: AudioSystem): void {
    this.audio = a;
  }

  private pickVoice(): void {
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return;
    const en = voices.filter((v) => /^en[-_]/i.test(v.lang));
    const prefer = ['Daniel', 'Fred', 'Alex', 'Ralph', 'Google UK English Male', 'Microsoft Guy', 'Microsoft David', 'Aaron', 'Arthur', 'Google US English'];
    for (const p of prefer) {
      const v = en.find((x) => x.name.includes(p));
      if (v) {
        this.voice = v;
        return;
      }
    }
    this.voice = en[0] ?? voices[0];
  }

  /**
   * Say a line. priority: 2 = interrupt anything, 1 = normal, 0 = only if quiet.
   * cooldown (s) prevents the same key repeating too often.
   */
  say(key: LineKey, priority = 1, cooldown = 4): void {
    if (!this.settings.voice) return;
    const now = performance.now() / 1000;
    const last = this.lastSaid.get(key) ?? -999;
    if (now - last < cooldown) return;
    if (priority === 0 && now < this.busyUntil) return;
    this.lastSaid.set(key, now);
    const opts = LINES[key];
    const text = opts[Math.floor(Math.random() * opts.length)];
    this.stinger(key);
    if (!this.available || !this.audio) return;
    try {
      const synth = window.speechSynthesis;
      if (priority >= 1 && synth.speaking) synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      if (this.voice) u.voice = this.voice;
      u.lang = this.voice?.lang ?? 'en-US';
      const big = key === 'go' || key === 'finishWin' || key === 'welcome' || key === 'gameOver' || key === 'record';
      u.rate = big ? 1.0 : 1.12;
      u.pitch = big ? 0.75 : 0.9;
      u.volume = Math.min(1, (this.settings.sfx / 10) * 1.1);
      synth.speak(u);
      const dur = 0.35 + text.length * 0.06;
      this.busyUntil = now + dur;
      this.audio.duck(0.5, dur);
    } catch {
      /* speech unavailable */
    }
  }

  /** Short synth hit under announcements. */
  private stinger(key: LineKey): void {
    const a = this.audio;
    if (!a || !a.running) return;
    if (key === 'finishWin' || key === 'record') a.fanfare();
  }

  cancel(): void {
    if (this.available) window.speechSynthesis.cancel();
  }
}
