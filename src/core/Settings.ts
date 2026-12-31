export interface Settings {
  crt: boolean;
  curvature: boolean;
  aspect: '4:3' | 'wide';
  music: number; // 0..10
  sfx: number; // 0..10
  voice: boolean;
  difficulty: 0 | 1 | 2; // easy / normal / hard
  demoSound: boolean;
}

const KEY = 'turboapex98.settings.v1';

const DEFAULTS: Settings = {
  crt: true,
  curvature: true,
  aspect: '4:3',
  music: 7,
  sfx: 8,
  voice: true,
  difficulty: 1,
  demoSound: true,
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    /* ignore corrupt storage */
  }
  return { ...DEFAULTS };
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage may be unavailable (private mode) */
  }
}

export const DIFFICULTY_NAMES = ['EASY', 'NORMAL', 'HARD'];
