/** Local persistent leaderboard (per track), arcade style: 10 entries each. */
export interface ScoreEntry {
  name: string;
  time: number; // total race time in ms
  car: string; // car id
  best: number; // best lap ms
  date: number;
}

const KEY = 'turboapex98.rankings.v2';
const MAX = 10;

type Table = Record<string, ScoreEntry[]>;

/** Factory default table, like a freshly installed cabinet. Times are per track. */
const DEFAULT_NAMES = ['ACE', 'RAD', 'MAX', 'KEN', 'YUI', 'ZAP', 'JET', 'GTR', 'SUN', 'NEO'];
const DEFAULT_CARS = ['hayate', 'tempesta', 'zenith', 'roadking', 'badger'];
const DEFAULT_BASE: Record<string, [number, number, number]> = {
  // [winning time, step between entries] in ms, laps. #1 is a little quicker than a clean CPU run;
  // #10 is within reach of a tidy first finish.
  sunshine: [101000, 3600, 3],
  emerald: [140000, 4400, 3],
  midnight: [129000, 3400, 2],
};

function defaults(trackId: string): ScoreEntry[] {
  const [base, step, laps] = DEFAULT_BASE[trackId] ?? [150000, 3000, 3];
  return DEFAULT_NAMES.map((name, i) => ({
    name,
    time: base + i * step + ((i * 977) % 900),
    car: DEFAULT_CARS[i % DEFAULT_CARS.length],
    best: Math.round((base + i * step) / (laps + 0.12)),
    date: 0,
  }));
}

function load(): Table {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Table;
  } catch {
    /* ignore */
  }
  return {};
}

function save(t: Table): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(t));
  } catch {
    /* ignore */
  }
}

export function getScores(trackId: string): ScoreEntry[] {
  const t = load();
  const list = t[trackId];
  if (!list || !Array.isArray(list) || list.length === 0) return defaults(trackId);
  return list.slice().sort((a, b) => a.time - b.time).slice(0, MAX);
}

/** Returns the rank (0-based) the time would get, or -1 if it does not qualify. */
export function qualifyingRank(trackId: string, time: number): number {
  const list = getScores(trackId);
  for (let i = 0; i < list.length; i++) if (time < list[i].time) return i;
  return list.length < MAX ? list.length : -1;
}

export function addScore(trackId: string, entry: ScoreEntry): number {
  const t = load();
  const list = getScores(trackId);
  list.push(entry);
  list.sort((a, b) => a.time - b.time);
  t[trackId] = list.slice(0, MAX);
  save(t);
  return t[trackId].indexOf(entry);
}

export function clearScores(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

const LAP_KEY = 'turboapex98.bestlaps.v1';
export function getBestLap(trackId: string): { time: number; name: string } | null {
  try {
    const raw = localStorage.getItem(LAP_KEY);
    if (raw) {
      const t = JSON.parse(raw) as Record<string, { time: number; name: string }>;
      return t[trackId] ?? null;
    }
  } catch {
    /* ignore */
  }
  return null;
}
export function setBestLap(trackId: string, time: number, name: string): void {
  try {
    const raw = localStorage.getItem(LAP_KEY);
    const t = raw ? (JSON.parse(raw) as Record<string, { time: number; name: string }>) : {};
    t[trackId] = { time, name };
    localStorage.setItem(LAP_KEY, JSON.stringify(t));
  } catch {
    /* ignore */
  }
}
export function clearBestLaps(): void {
  try {
    localStorage.removeItem(LAP_KEY);
  } catch {
    /* ignore */
  }
}
