/** The Checkup's rows in words: when each item was checked or ticked, and how they're grouped. */
import type { CheckupItem } from '@/api/checkup';
import { ago } from '@/features/overview/model';

const DATE = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const DATE_YEAR = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/** "Nov 16" this year, else "Nov 16, 2025". */
export function shortDate(iso: string, now: number): string {
  const d = new Date(iso);
  return d.getFullYear() === new Date(now).getFullYear() ? DATE.format(d) : DATE_YEAR.format(d);
}

/** "Last checked 3 min ago", "Ticked by Ana, Nov 16 · Check again by Feb 14", or "Not done yet". */
export function itemMeta(item: CheckupItem, now: number): string {
  if (item.group === 'verified') return item.checked_at ? `Last checked ${ago(item.checked_at, now)}` : 'Not checked yet';
  if (item.group === 'manual') {
    if (!item.ticked_at) return 'Not done yet';
    const ticked = `Ticked by ${item.ticked_by_name ?? 'someone no longer in this Circle'}, ${shortDate(item.ticked_at, now)}`;
    if (item.key === 'firmware' && item.due_at) {
      return item.status === 'done' ? `${ticked} · Check again by ${shortDate(item.due_at, now)}` : `${ticked} · Due again`;
    }
    return ticked;
  }
  return item.summary;
}

/** Needs attention first (attention before not-checked and stale), then Done; server order within. */
export function split(items: CheckupItem[]): { open: CheckupItem[]; done: CheckupItem[] } {
  const rank = { attention: 0, unknown: 1, stale: 2, done: 3 } as const;
  const open = items.filter((i) => i.status !== 'done');
  open.sort((a, b) => rank[a.status] - rank[b.status]);
  return { open, done: items.filter((i) => i.status === 'done') };
}

/** The item Overview's card names: the first that needs attention. */
export function topAttention(items: CheckupItem[]): CheckupItem | undefined {
  return split(items).open[0];
}
