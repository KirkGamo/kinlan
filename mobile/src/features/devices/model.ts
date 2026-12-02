/** How a device's state reads in the list, the map and the sheet (briefs.md section 2). */
import type { Device } from '@/api/overview';
import type { ChipTone } from '@/components/ui';

export type Filter = 'all' | 'review' | 'online' | 'offline';
export const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'review', label: 'Needs review' },
  { key: 'online', label: 'Online' },
  { key: 'offline', label: 'Offline' },
];

export function matches(d: Device, f: Filter): boolean {
  if (f === 'review') return d.needs_review;
  if (f === 'online') return d.online;
  if (f === 'offline') return !d.online;
  return true;
}

export function chip(d: Device, stale = false): { tone: ChipTone; label: string } {
  if (d.needs_review) return { tone: 'new', label: 'New' };
  if (stale) return { tone: 'neutral', label: 'Unknown' }; // agent offline: online flags are old
  return d.online ? { tone: 'ok', label: 'Online' } : { tone: 'neutral', label: 'Offline' };
}

/** Online or not, said separately from "New" (the sheet shows both). */
export function presence(d: Device, stale = false): { tone: ChipTone; label: string } {
  if (stale) return { tone: 'neutral', label: 'Unknown' };
  return d.online ? { tone: 'ok', label: 'Online' } : { tone: 'neutral', label: 'Offline' };
}

/** "192.168.1.23 · Apple", leaving out what isn't known. The address comes first: when the row
 * runs out of room, a long maker's name is cut, not the address (harden pass, #96). */
export function facts(d: Device): string {
  return [d.is_agent ? 'The agent PC' : null, d.ip, d.vendor].filter(Boolean).join(' · ') || d.mac;
}

/** Randomized (locally administered) hardware addresses: the second hex digit is 2, 6, A or E. */
export function isPrivateAddress(mac: string): boolean {
  return /^.[26ae]/i.test(mac);
}

/** The search under the title: name, maker, IP address or owner, ignoring case. */
export function searchMatches(d: Device, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [d.display_name, d.vendor, d.ip, d.owner?.display_name].some((v) => v != null && v.toLowerCase().includes(q));
}

/** Whose it is, in a word: a person, Shared, or nothing when nobody has said. */
export function ownerName(d: Device): string | null {
  return d.owner?.display_name ?? (d.owner_set ? 'Shared' : null);
}

/**
 * A row's second line: the owner (when the list isn't already grouped by person), then the
 * address and maker, then Trusted.
 */
export function rowLine(d: Device, withOwner: boolean): string {
  return [withOwner ? ownerName(d) : null, facts(d), d.trusted ? 'Trusted' : null].filter(Boolean).join(' · ');
}

/**
 * Older devices: not seen for 30 days, or 7 for a private address (the address changed, so the
 * device usually came back as another). Their second line says when they were last seen.
 */
export function lastSeenLine(d: Device): string {
  const when = new Date(d.last_seen_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  return `Last seen ${when}`;
}
