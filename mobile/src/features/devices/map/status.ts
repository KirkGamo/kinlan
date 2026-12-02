/**
 * What the map says about each device and link, from measured data only (Plan C, "honest
 * numbers"): links carry a colour only where KinLAN has a fresh measurement, and stale data (the
 * agent offline) is never green.
 */
import type { SiteSummary } from '@/api/circles';
import type { Device } from '@/api/overview';
import type { IconName } from '@/components/ui';
import { ms, SLOW_MS } from '@/features/overview/model';
import type { Palette } from '@/theme';

/** A device's ping test colours its link for this long. */
export const FRESH_PING_MS = 10 * 60_000;

export type Tone = 'green' | 'orange' | 'red' | 'grey';

export function toneColor(colors: Palette, tone: Tone): string {
  return tone === 'grey' ? colors.unlitRing : colors[tone];
}

export type ProblemKey = 'seen_again' | 'reported' | 'risky' | 'new';

/** Problems in priority order: the first one a device has is its badge. */
export const PROBLEMS: Record<ProblemKey, { word: string; icon: IconName; tone: Tone }> = {
  seen_again: { word: 'Still on the network', icon: 'warning', tone: 'red' },
  reported: { word: 'Reported', icon: 'eye', tone: 'red' },
  risky: { word: 'Risky port', icon: 'shield', tone: 'orange' },
  new: { word: 'New', icon: 'plus', tone: 'orange' },
};

export function problemsOf(d: Device): ProblemKey[] {
  const out: ProblemKey[] = [];
  if (d.block_state === 'seen_again') out.push('seen_again');
  if (d.reported_at) out.push('reported');
  if (d.open_risky_ports > 0) out.push('risky');
  if (d.needs_review) out.push('new');
  return out;
}

/** A link's look: colour, whether it's drawn broken (dashed), and what it says. */
export type LinkLook = { tone: Tone; measured: boolean; broken: boolean; text: string };

const UNMEASURED: LinkLook = { tone: 'grey', measured: false, broken: false, text: 'not measured lately' };

/** A device's link, from its last ping test while it's under 10 minutes old. */
export function deviceLink(d: Device, now: number, stale: boolean): LinkLook {
  const p = d.last_ping;
  if (stale || !p || now - Date.parse(p.ts) > FRESH_PING_MS) return UNMEASURED;
  if (p.received === 0) return { tone: 'red', measured: true, broken: true, text: 'no reply' };
  const slow = p.loss_pct > 0 || (p.avg_ms ?? 0) > SLOW_MS;
  const loss = p.loss_pct > 0 ? `, ${Math.round(p.loss_pct)}% lost` : '';
  return { tone: slow ? 'orange' : 'green', measured: true, broken: false, text: `${ms(p.avg_ms)}${loss}` };
}

/** The router link (measured from the agent's PC), from the live summary. */
export function gatewayLink(summary: SiteSummary | undefined, stale: boolean): LinkLook {
  const g = summary?.gateway;
  if (stale || !g) return { ...UNMEASURED, text: '—' };
  if (!g.ok) return { tone: 'red', measured: true, broken: true, text: 'no reply' };
  return { tone: (g.rtt_ms ?? 0) > SLOW_MS ? 'orange' : 'green', measured: true, broken: false, text: ms(g.rtt_ms) };
}

/** The internet link, from the live summary; an open outage breaks it. */
export function internetLink(summary: SiteSummary | undefined, stale: boolean): LinkLook {
  const i = summary?.internet;
  if (stale || !summary) return { ...UNMEASURED, text: '—' };
  if (summary.open_outage_since || (i && !i.ok)) return { tone: 'red', measured: true, broken: true, text: 'no reply' };
  if (!i) return { ...UNMEASURED, text: '—' };
  return { tone: (i.rtt_ms ?? 0) > SLOW_MS ? 'orange' : 'green', measured: true, broken: false, text: ms(i.rtt_ms) };
}

/** Online, Offline, or Unknown while the agent is offline (its online flags are old). */
export function presenceWord(d: Device, stale: boolean): string {
  return stale ? 'status unknown' : d.online ? 'online' : 'offline';
}
