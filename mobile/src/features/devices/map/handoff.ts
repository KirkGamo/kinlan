/**
 * What the Devices map card hands to the full-screen map as it opens: the site, where the card
 * was looking, and its focus. A module-level value rather than route params, because the view is
 * a few numbers that don't belong in a URL; the route reads it once, as it mounts.
 */
import type { MapFilter } from './filters';

/** A view of the map: the zoom over the fitted map, and the map point at the view's centre. */
export type ViewPoint = { zoom: number; cx: number; cy: number };

export type MapHandoff = {
  siteId: string;
  view: ViewPoint | null;
  /** The person (cluster key) the card was showing, if any. */
  person: string | null;
  /** The search under the Devices title, and the nearest full-screen filter chip. */
  query: string;
  filter: MapFilter;
};

let pending: MapHandoff | null = null;

export function handOffMap(h: MapHandoff): void {
  pending = h;
}

/** The card's state for this site, or nothing (opened from a link, or another site). */
export function readHandoff(siteId: string): MapHandoff | null {
  return pending && pending.siteId === siteId ? pending : null;
}
