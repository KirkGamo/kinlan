/** The full-screen map's filter chips: what stays bright (the rest dims, nothing disappears). */
import type { Device } from '@/api/overview';

import type { Filter } from '../model';

export type MapFilter = 'all' | 'new' | 'offline' | 'problems';

export const MAP_FILTERS: { key: MapFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'new', label: 'New' },
  { key: 'offline', label: 'Offline' },
  { key: 'problems', label: 'Problems' },
];

/** `problems`: the ids of devices with a problem badge (looks.ts problemIds). */
export function mapMatches(d: Device, f: MapFilter, problems: Set<string>): boolean {
  if (f === 'new') return d.needs_review;
  if (f === 'offline') return !d.online;
  if (f === 'problems') return problems.has(d.id);
  return true;
}

/** The card's list filter (or its Show problems) as the nearest full-screen chip. */
export function fromCard(filter: Filter, problemsOnly: boolean): MapFilter {
  if (problemsOnly) return 'problems';
  if (filter === 'review') return 'new';
  if (filter === 'offline') return 'offline';
  return 'all';
}
