import type { TrackDef } from '../TrackDef';
import { emerald } from './emerald';
import { midnight } from './midnight';
import { sunshine } from './sunshine';

export const TRACKS: TrackDef[] = [sunshine, emerald, midnight];

export function trackById(id: string): TrackDef {
  return TRACKS.find((t) => t.id === id) ?? TRACKS[0];
}
