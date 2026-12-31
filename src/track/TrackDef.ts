import type * as THREE from 'three';
import type { RoadStyle } from '../render/Textures';
import type { Track } from './Track';
import type { Terrain } from './Terrain';
import type { Scenery } from './Scenery';
import type { Sky } from '../render/Sky';

export type WallType = 'concrete' | 'fence' | 'armco' | 'rock' | 'railing' | 'tyres' | 'none';
export const WALL_TYPES: WallType[] = ['concrete', 'fence', 'armco', 'rock', 'railing', 'tyres', 'none'];

export const FLAG_TUNNEL = 1;
export const FLAG_BRIDGE = 2;
export const FLAG_NOKERB = 4;
export const FLAG_PIT = 8;

export interface SegmentDef {
  /** Straight length in metres. */
  len?: number;
  /** Arc: [radius, angle in degrees]; positive angle turns left. */
  arc?: [number, number];
  /** Elevation (m) at the END of this segment. */
  h?: number;
  /** Road width (m) from this segment on. */
  w?: number;
  /** Verge widths (road edge to wall) from this segment on. */
  vl?: number;
  vr?: number;
  /** Wall types from this segment on. */
  wl?: WallType;
  wr?: WallType;
  tags?: ('tunnel' | 'bridge' | 'nokerb' | 'pit')[];
  /** Banking multiplier for this segment. */
  bank?: number;
  /** Free-form scenery hints for each side, from this segment on. */
  left?: string;
  right?: string;
  /** Auto-adjust the length of this straight to close the loop. */
  adjust?: boolean;
}

export interface TrackTheme {
  night: boolean;
  skyTop: number;
  skyHorizon: number;
  skyGround: number;
  fog: number;
  fogNear: number;
  fogFar: number;
  sun: number;
  sunIntensity: number;
  sunDir: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  road: RoadStyle;
  vergeTex: 'grass' | 'grassStripe' | 'sand' | 'gravel' | 'nightGrass';
  clouds: number;
  stars: boolean;
  sunVisible: boolean;
}

export interface TerrainSpec {
  /** World size margin around the track bounds (m). */
  margin: number;
  cell: number;
  /**
   * Additional height on top of the IDW road-height field. dist = distance to the
   * nearest road centre, i = that sample (-1 if none), lat = signed lateral offset
   * from it (negative = left of the driving direction).
   */
  shape: (x: number, z: number, dist: number, roadY: number, i: number, lat: number) => number;
  /** Optional hook run once before the heightfield is generated. */
  prepare?: (track: Track) => void;
  /** Vertex colour by final height/slope. */
  color: (h: number, slope: number, x: number, z: number, dist: number) => [number, number, number];
  /** Height to use far away from the road. */
  baseHeight: number;
  blend: number;
  noiseAmp: number;
}

export interface BuildContext {
  track: Track;
  terrain: Terrain;
  group: THREE.Group;
  scenery: Scenery;
  sky: Sky;
  night: boolean;
}

export interface TrackDef {
  id: string;
  name: string;
  subtitle: string;
  /** One-line description for the course select screen. */
  blurb?: string;
  difficulty: 1 | 2 | 3;
  laps: number;
  width: number;
  vergeL: number;
  vergeR: number;
  wallL: WallType;
  wallR: WallType;
  wallHeight: number;
  bankK: number;
  maxBank: number;
  kerbs: boolean;
  startHeading: number;
  segments: SegmentDef[];
  /** Checkpoint positions as lap fractions (start line excluded). */
  checkpoints: number[];
  /** Seconds: initial time, then extension at each checkpoint, last entry for crossing the line. */
  time: { initial: number; extend: number[] };
  theme: TrackTheme;
  terrain: TerrainSpec;
  music: string;
  /** AI pace multiplier for this track. */
  aiPace: number;
  /** Grid offset: metres behind the line for pole position. */
  gridBack: number;
  decorate: (ctx: BuildContext) => void;
}
