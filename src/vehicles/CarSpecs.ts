/**
 * Five original fictional cars. Bodies are lofted from cross-sections:
 * [z, y0, w0, y1, w1, y2, w2, y3, w3, kind]
 *  z   : longitudinal position (front +)
 *  y0/w0: bottom height / half width
 *  y1/w1: lower side (bumper line)
 *  y2/w2: shoulder (beltline)
 *  y3/w3: top edge (hood, roof or deck)
 *  kind : faces from this section to the next: n=hood, w=windshield, r=roof, b=rear glass, t=deck, e=end
 */
export type Section = [number, number, number, number, number, number, number, number, number, 'n' | 'w' | 'r' | 'b' | 't' | 'e'];

export interface Paint {
  name: string;
  body: number;
  accent: number;
  stripe: number;
}

export interface CarPhysicsSpec {
  mass: number;
  topSpeed: number; // km/h
  accel: number; // m/s^2 at peak torque in top-gear terms
  gearTop: number[]; // km/h at redline per gear
  grip: number; // lateral damping (1/s)
  latMax: number; // m/s^2
  steer: number;
  driftAngle: number; // deg
  driftLat: number;
  driftScrub: number;
  offroad: number;
  brake: number;
}

export interface EngineSound {
  cyl: number;
  idle: number;
  redline: number;
  tone: number; // filter brightness 0..1
  grit: number; // distortion 0..1
}

export interface CarSpec {
  id: string;
  name: string;
  kind: string;
  origin: string;
  sections: Section[];
  sideGlassRear: boolean;
  wheel: { r: number; w: number; x: number; fz: number; rz: number; rearW?: number };
  head: [number, number, number, number]; // x, y, w, h on the nose (mirrored)
  tail: [number, number, number, number];
  extras: {
    wing?: { z: number; y: number; w: number; chord: number; struts: number };
    hoodScoop?: boolean;
    roofScoop?: boolean;
    rallyLights?: boolean;
    ducktail?: boolean;
    splitter?: boolean;
    popups?: boolean;
    sideIntakes?: boolean;
    chromeBumpers?: boolean;
    mudflaps?: boolean;
    stripes: 'twin' | 'center' | 'none' | 'band';
  };
  stats: { speed: number; accel: number; handling: number; drift: number };
  blurb: string;
  paints: Paint[];
  phys: CarPhysicsSpec;
  engine: EngineSound;
}

export const CARS: CarSpec[] = [
  {
    id: 'hayate',
    name: 'HAYATE RS',
    kind: 'SPORTS COUPE',
    origin: 'JAPAN',
    sections: [
      [2.25, 0.3, 0.72, 0.42, 0.8, 0.56, 0.76, 0.62, 0.6, 'n'],
      [2.05, 0.22, 0.84, 0.42, 0.9, 0.66, 0.88, 0.71, 0.7, 'n'],
      [1.25, 0.2, 0.86, 0.42, 0.91, 0.72, 0.9, 0.79, 0.76, 'n'],
      [0.55, 0.2, 0.86, 0.42, 0.91, 0.75, 0.89, 0.84, 0.74, 'w'],
      [-0.35, 0.2, 0.86, 0.42, 0.91, 0.77, 0.86, 1.24, 0.6, 'r'],
      [-0.95, 0.2, 0.86, 0.42, 0.91, 0.77, 0.86, 1.22, 0.6, 'b'],
      [-1.7, 0.22, 0.86, 0.44, 0.91, 0.78, 0.88, 0.94, 0.74, 't'],
      [-2.1, 0.26, 0.84, 0.48, 0.89, 0.78, 0.86, 0.92, 0.72, 't'],
      [-2.22, 0.32, 0.78, 0.5, 0.82, 0.74, 0.8, 0.86, 0.66, 'e'],
    ],
    sideGlassRear: false,
    wheel: { r: 0.33, w: 0.26, x: 0.8, fz: 1.36, rz: -1.34 },
    head: [0.48, 0.5, 0.34, 0.09],
    tail: [0.52, 0.7, 0.36, 0.1],
    extras: { wing: { z: -1.95, y: 1.18, w: 1.7, chord: 0.36, struts: 0.22 }, popups: true, stripes: 'twin' },
    stats: { speed: 7, accel: 7, handling: 8, drift: 9 },
    blurb: 'BALANCED TWIN-TURBO COUPE. THE DRIFT KING.',
    paints: [
      { name: 'SUNBURST RED', body: 0xe8141e, accent: 0x18181e, stripe: 0xffffff },
      { name: 'CHAMPION WHITE', body: 0xf4f4f6, accent: 0x202028, stripe: 0xe8141e },
      { name: 'MIDNIGHT PURPLE', body: 0x4a1a8a, accent: 0x101018, stripe: 0x31d7ff },
      { name: 'RACING YELLOW', body: 0xffcf1a, accent: 0x18181e, stripe: 0x18181e },
      { name: 'NEON TEAL', body: 0x10c8b0, accent: 0x101018, stripe: 0xff2d9b },
    ],
    phys: {
      mass: 1.0,
      topSpeed: 298,
      accel: 11.2,
      gearTop: [92, 140, 186, 230, 270, 310],
      grip: 10,
      latMax: 25,
      steer: 1.0,
      driftAngle: 44,
      driftLat: 1.28,
      driftScrub: 0.75,
      offroad: 1.0,
      brake: 26,
    },
    engine: { cyl: 6, idle: 950, redline: 8200, tone: 0.65, grit: 0.35 },
  },
  {
    id: 'roadking',
    name: 'ROADKING 454',
    kind: 'MUSCLE CAR',
    origin: 'USA',
    sections: [
      [2.36, 0.3, 0.8, 0.5, 0.88, 0.72, 0.88, 0.78, 0.8, 'n'],
      [2.2, 0.24, 0.87, 0.5, 0.93, 0.76, 0.92, 0.84, 0.82, 'n'],
      [0.62, 0.22, 0.88, 0.5, 0.95, 0.8, 0.93, 0.9, 0.8, 'w'],
      [-0.2, 0.22, 0.88, 0.5, 0.95, 0.82, 0.9, 1.32, 0.66, 'r'],
      [-0.9, 0.22, 0.88, 0.5, 0.95, 0.82, 0.9, 1.3, 0.66, 'b'],
      [-1.95, 0.24, 0.88, 0.52, 0.95, 0.84, 0.92, 0.98, 0.82, 't'],
      [-2.3, 0.28, 0.86, 0.54, 0.93, 0.84, 0.9, 0.96, 0.8, 't'],
      [-2.38, 0.34, 0.8, 0.54, 0.86, 0.8, 0.84, 0.9, 0.76, 'e'],
    ],
    sideGlassRear: false,
    wheel: { r: 0.36, w: 0.28, x: 0.82, fz: 1.46, rz: -1.42, rearW: 0.36 },
    head: [0.6, 0.62, 0.2, 0.12],
    tail: [0.5, 0.72, 0.5, 0.1],
    extras: { hoodScoop: true, ducktail: true, chromeBumpers: true, stripes: 'twin' },
    stats: { speed: 9, accel: 9, handling: 5, drift: 7 },
    blurb: 'BIG BLOCK V8. HUGE POWER, LOOSE TAIL.',
    paints: [
      { name: 'HIGHWAY BLUE', body: 0x1e4ae0, accent: 0x101018, stripe: 0xffffff },
      { name: 'STOPLIGHT ORANGE', body: 0xff6a00, accent: 0x101010, stripe: 0x101010 },
      { name: 'JET BLACK', body: 0x16161c, accent: 0x303038, stripe: 0xffcf1a },
      { name: 'CHERRY RED', body: 0xc8102a, accent: 0x101010, stripe: 0xffffff },
      { name: 'MINT GREEN', body: 0x7ae0b0, accent: 0x182018, stripe: 0xffffff },
    ],
    phys: {
      mass: 1.25,
      topSpeed: 306,
      accel: 12.6,
      gearTop: [118, 186, 254, 318],
      grip: 8.2,
      latMax: 22.5,
      steer: 0.92,
      driftAngle: 50,
      driftLat: 1.2,
      driftScrub: 0.9,
      offroad: 1.05,
      brake: 24,
    },
    engine: { cyl: 8, idle: 750, redline: 6600, tone: 0.38, grit: 0.7 },
  },
  {
    id: 'tempesta',
    name: 'TEMPESTA V12',
    kind: 'SUPERCAR',
    origin: 'ITALY',
    sections: [
      [2.25, 0.24, 0.8, 0.33, 0.88, 0.44, 0.86, 0.48, 0.7, 'n'],
      [1.95, 0.2, 0.93, 0.36, 0.99, 0.54, 0.97, 0.6, 0.8, 'n'],
      [1.05, 0.18, 0.95, 0.38, 1.01, 0.66, 0.99, 0.72, 0.8, 'w'],
      [-0.05, 0.18, 0.95, 0.38, 1.01, 0.7, 0.96, 1.12, 0.58, 'r'],
      [-0.55, 0.18, 0.95, 0.38, 1.01, 0.72, 0.98, 1.1, 0.58, 'b'],
      [-1.75, 0.2, 0.97, 0.4, 1.03, 0.76, 1.01, 0.86, 0.84, 't'],
      [-2.15, 0.24, 0.95, 0.44, 1.01, 0.76, 0.99, 0.84, 0.86, 't'],
      [-2.26, 0.3, 0.88, 0.46, 0.94, 0.72, 0.92, 0.8, 0.8, 'e'],
    ],
    sideGlassRear: false,
    wheel: { r: 0.34, w: 0.3, x: 0.84, fz: 1.4, rz: -1.36, rearW: 0.38 },
    head: [0.55, 0.38, 0.3, 0.06],
    tail: [0.55, 0.62, 0.34, 0.08],
    extras: { wing: { z: -1.9, y: 1.16, w: 1.9, chord: 0.42, struts: 0.3 }, sideIntakes: true, stripes: 'center' },
    stats: { speed: 10, accel: 6, handling: 7, drift: 5 },
    blurb: 'MID-ENGINE V12 WEDGE. FASTEST IN A STRAIGHT LINE.',
    paints: [
      { name: 'ROSSO CORSA', body: 0xd80c10, accent: 0x18181e, stripe: 0xffffff },
      { name: 'GIALLO SOLE', body: 0xffd800, accent: 0x18181e, stripe: 0x18181e },
      { name: 'BIANCO', body: 0xf0f0f4, accent: 0x202028, stripe: 0x1e4ae0 },
      { name: 'VERDE LIME', body: 0x6ae020, accent: 0x18181e, stripe: 0x18181e },
      { name: 'NERO', body: 0x18181e, accent: 0x303038, stripe: 0xff6a00 },
    ],
    phys: {
      mass: 1.1,
      topSpeed: 328,
      accel: 10.4,
      gearTop: [104, 156, 204, 252, 296, 341],
      grip: 10.5,
      latMax: 24.5,
      steer: 0.95,
      driftAngle: 36,
      driftLat: 1.14,
      driftScrub: 1.15,
      offroad: 1.15,
      brake: 27,
    },
    engine: { cyl: 12, idle: 1000, redline: 8600, tone: 0.85, grit: 0.25 },
  },
  {
    id: 'badger',
    name: 'BADGER 4WD',
    kind: 'RALLY HATCHBACK',
    origin: 'JAPAN',
    sections: [
      [2.0, 0.32, 0.78, 0.48, 0.84, 0.66, 0.84, 0.72, 0.72, 'n'],
      [1.85, 0.28, 0.84, 0.48, 0.88, 0.74, 0.88, 0.8, 0.76, 'n'],
      [1.05, 0.26, 0.86, 0.48, 0.9, 0.8, 0.88, 0.88, 0.76, 'w'],
      [0.25, 0.26, 0.86, 0.48, 0.9, 0.84, 0.84, 1.4, 0.66, 'r'],
      [-1.35, 0.26, 0.86, 0.48, 0.9, 0.84, 0.84, 1.38, 0.66, 'b'],
      [-1.92, 0.28, 0.86, 0.5, 0.9, 0.84, 0.86, 1.06, 0.74, 'e'],
    ],
    sideGlassRear: true,
    wheel: { r: 0.34, w: 0.26, x: 0.8, fz: 1.25, rz: -1.2 },
    head: [0.5, 0.58, 0.24, 0.1],
    tail: [0.62, 0.78, 0.16, 0.22],
    extras: { roofScoop: true, rallyLights: true, mudflaps: true, wing: { z: -1.72, y: 1.42, w: 1.36, chord: 0.3, struts: 0.06 }, stripes: 'band' },
    stats: { speed: 5, accel: 10, handling: 9, drift: 8 },
    blurb: 'TURBO 4WD RALLY HATCH. QUICK OFF THE LINE AND ON THE DIRT.',
    paints: [
      { name: 'RALLY WHITE', body: 0xf4f4f6, accent: 0x1e4ae0, stripe: 0xff2d4a },
      { name: 'WORLD BLUE', body: 0x1e3ec8, accent: 0xffcf1a, stripe: 0xffcf1a },
      { name: 'SAFARI GREEN', body: 0x2e8a3a, accent: 0xf4f4f6, stripe: 0xffffff },
      { name: 'POP PINK', body: 0xff5cc8, accent: 0x18181e, stripe: 0x31d7ff },
      { name: 'GRAVEL GREY', body: 0x8a8e98, accent: 0xff6a00, stripe: 0xff6a00 },
    ],
    phys: {
      mass: 0.92,
      topSpeed: 276,
      accel: 13.4,
      gearTop: [96, 146, 194, 240, 287],
      grip: 11,
      latMax: 25.5,
      steer: 1.12,
      driftAngle: 42,
      driftLat: 1.24,
      driftScrub: 0.7,
      offroad: 0.4,
      brake: 27,
    },
    engine: { cyl: 4, idle: 1100, redline: 7800, tone: 0.75, grit: 0.55 },
  },
  {
    id: 'zenith',
    name: 'ZENITH TC',
    kind: 'TOURING CAR',
    origin: 'GERMANY',
    sections: [
      [2.3, 0.2, 0.82, 0.42, 0.9, 0.64, 0.88, 0.7, 0.76, 'n'],
      [2.1, 0.16, 0.9, 0.42, 0.96, 0.7, 0.94, 0.78, 0.8, 'n'],
      [0.9, 0.16, 0.92, 0.42, 0.97, 0.76, 0.93, 0.84, 0.8, 'w'],
      [0.05, 0.16, 0.92, 0.42, 0.97, 0.8, 0.88, 1.3, 0.66, 'r'],
      [-1.05, 0.16, 0.92, 0.42, 0.97, 0.8, 0.88, 1.28, 0.66, 'b'],
      [-1.75, 0.18, 0.92, 0.44, 0.97, 0.82, 0.92, 0.92, 0.8, 't'],
      [-2.25, 0.2, 0.9, 0.46, 0.95, 0.82, 0.9, 0.9, 0.8, 't'],
      [-2.32, 0.26, 0.84, 0.48, 0.88, 0.78, 0.86, 0.86, 0.74, 'e'],
    ],
    sideGlassRear: true,
    wheel: { r: 0.33, w: 0.3, x: 0.82, fz: 1.4, rz: -1.38 },
    head: [0.55, 0.52, 0.3, 0.1],
    tail: [0.55, 0.7, 0.3, 0.1],
    extras: { wing: { z: -2.0, y: 1.2, w: 1.8, chord: 0.38, struts: 0.26 }, splitter: true, stripes: 'band' },
    stats: { speed: 7, accel: 7, handling: 10, drift: 4 },
    blurb: 'SEDAN-BASED TOURING RACER. GLUED TO THE ROAD.',
    paints: [
      { name: 'TEAM SILVER', body: 0xc8ccd6, accent: 0x1e4ae0, stripe: 0xff2d4a },
      { name: 'TEAM ORANGE', body: 0xff7a10, accent: 0x18181e, stripe: 0x1e4ae0 },
      { name: 'TEAM BLUE', body: 0x1a3aa8, accent: 0xffffff, stripe: 0xffcf1a },
      { name: 'TEAM WHITE', body: 0xf4f4f6, accent: 0x18a040, stripe: 0x18a040 },
      { name: 'TEAM BLACK', body: 0x1a1a22, accent: 0xffcf1a, stripe: 0xff2d4a },
    ],
    phys: {
      mass: 1.05,
      topSpeed: 296,
      accel: 11.6,
      gearTop: [98, 146, 190, 232, 272, 308],
      grip: 12.5,
      latMax: 27.5,
      steer: 1.05,
      driftAngle: 32,
      driftLat: 1.08,
      driftScrub: 1.1,
      offroad: 0.95,
      brake: 29,
    },
    engine: { cyl: 6, idle: 1000, redline: 9200, tone: 0.9, grit: 0.4 },
  },
];

export function carById(id: string): CarSpec {
  return CARS.find((c) => c.id === id) ?? CARS[0];
}
