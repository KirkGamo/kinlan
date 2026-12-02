import type { Alert } from '@/api/alerts';
import type { ChipTone } from '@/components/ui';
import { clock, day } from '@/features/overview/model';

/** Severity as icon + word (never colour alone); "back online" reads as good news. */
export function severity(a: Alert): { tone: ChipTone; label: string } {
  if (a.type === 'back_online') return { tone: 'ok', label: 'Back online' };
  // A member doesn't recognise a device: a warning, worded as what happened.
  if (a.type === 'device_reported') return { tone: 'new', label: 'Reported' };
  if (a.severity === 'critical') return { tone: 'down', label: 'Critical' };
  if (a.severity === 'warning') return { tone: 'new', label: 'Warning' };
  return { tone: 'neutral', label: 'Info' };
}

/** Where tapping an alert goes: the device it's about, or Diagnose for connection problems. */
export function deviceOf(a: Alert): string | null {
  if (a.type !== 'new_device' && a.type !== 'risky_port' && a.type !== 'device_reported') return null;
  return a.subject_ref?.split(':')[0] ?? null;
}

/** How a resolved alert ended: the server resolved it, or someone acknowledged it. */
export function ending(a: Alert): string {
  if (a.resolved_at) return `Resolved ${day(a.resolved_at, '')}`;
  if (a.acked_at) return `Acknowledged ${day(a.acked_at, '')}`;
  return '';
}

const DATE = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' });

/** "Today", "Yesterday", else "Monday, Nov 24": the day an alert was raised. */
export function dayHeading(iso: string, now: number): string {
  const d = new Date(iso);
  const today = new Date(now);
  if (d.toDateString() === today.toDateString()) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return DATE.format(d);
}

/** Alerts (newest first) in runs by day, keeping their order. */
export function byDay(items: Alert[], now: number): { heading: string; items: Alert[] }[] {
  const groups: { heading: string; items: Alert[] }[] = [];
  for (const a of items) {
    const heading = dayHeading(a.created_at, now);
    const last = groups[groups.length - 1];
    if (last && last.heading === heading) last.items.push(a);
    else groups.push({ heading, items: [a] });
  }
  return groups;
}

/** The time on the right of a row: how long ago today, the clock time on earlier days. */
export function rowTime(a: Alert, heading: string, ago: (iso: string) => string): string {
  return heading === 'Today' ? ago(a.created_at) : clock(a.created_at);
}
