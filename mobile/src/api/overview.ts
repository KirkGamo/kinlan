/** The Overview's other reads: the 24-hour latency chart, devices and members (plan, Section 4.3). */
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from './client';
import type { Role } from './circles';
import { keys } from './keys';

export type LatencyPoint = {
  t: string;
  avg_ms: number | null; // null when every ping in the bucket was lost
  max_ms: number | null;
  loss_pct: number;
  samples: number;
};
type LatencySummary = {
  avg_ms: number | null;
  max_ms: number | null;
  loss_pct: number | null;
  samples: number;
};
type OutageSpan = {
  id: string;
  started_at: string;
  ended_at: string | null;
  ongoing: boolean;
  cause: 'isp' | 'lan' | 'unknown';
  /** agent: the agent measured the internet down; server: the agent itself went silent. */
  detected_by: 'agent' | 'server';
};
export type Latency = {
  bucket_seconds: number;
  since: string;
  until: string;
  series: { internet?: LatencyPoint[]; gateway?: LatencyPoint[] };
  summary: { internet?: LatencySummary; gateway?: LatencySummary };
  outages: OutageSpan[];
};

export type DeviceType = 'router' | 'computer' | 'laptop' | 'phone' | 'tv' | 'printer' | 'unknown';
export type Device = {
  id: string;
  site_id: string;
  display_name: string;
  custom_name: string | null;
  hostname: string | null;
  vendor: string | null;
  mac: string;
  ip: string | null;
  device_type: DeviceType;
  owner: { user_id: string; display_name: string } | null;
  /** Someone answered "Whose is this?": no owner then means Shared, else nobody has said yet. */
  owner_set?: boolean;
  trusted: boolean;
  baseline: boolean;
  needs_review: boolean;
  online: boolean;
  first_seen_at: string;
  last_seen_at: string;
  open_risky_ports: number;
  is_agent: boolean; // the PC running this site's agent
  /** A member tapped "I don't recognise this"; cleared when it's trusted. */
  reported_by_name: string | null;
  reported_at: string | null;
  /** When an owner or admin said they blocked it on the router ("I've blocked it"). */
  blocked_at: string | null;
  /** blocking: waiting for two scans without it; confirmed: not seen since; seen_again: back. */
  block_state: BlockState;
  /** The newest ping test, in short (servers before Dec 2026 leave it out). */
  last_ping?: LastPing | null;
  /** It used other private (randomised) addresses before; KinLAN recognises it by its name. */
  has_aliases?: boolean;
  /** Not seen for 30 days (7 for a private address): only in the older devices. */
  old?: boolean;
};
export type LastPing = { ts: string; received: number; loss_pct: number; avg_ms: number | null };
export type BlockState = 'none' | 'blocking' | 'confirmed' | 'seen_again';
export type Member = { user_id: string; display_name: string; email: string; role: Role };
type List<T> = { items: T[]; next_cursor: string | null };

/** How often each range refreshes: about one bucket's worth, and never faster than 30 s. */
const LATENCY_REFRESH: Record<LatencyRange, number> = { '1h': 30_000, '24h': 60_000, '7d': 300_000, '30d': 600_000 };
export type LatencyRange = '1h' | '24h' | '7d' | '30d';

export function useLatency(siteId: string | undefined, enabled = true, range: LatencyRange = '24h') {
  return useQuery({
    queryKey: keys.latency(siteId, range),
    queryFn: () => api<Latency>(`/sites/${siteId}/latency?range=${range}`),
    enabled: enabled && !!siteId,
    refetchInterval: LATENCY_REFRESH[range],
    placeholderData: (previous) => previous, // switching ranges keeps the old chart until the new one lands
  });
}

export type OutageEntry = {
  id: string;
  started_at: string;
  ended_at: string | null;
  duration_s: number | null;
  ongoing: boolean;
  cause: 'isp' | 'lan' | 'unknown';
  detected_by: 'agent' | 'server';
};

/** The outage log, newest first, 20 at a time (server GET /sites/{id}/outages). */
export function useOutages(siteId: string | undefined) {
  return useInfiniteQuery({
    queryKey: keys.outages(siteId),
    queryFn: ({ pageParam }) =>
      api<List<OutageEntry>>(`/sites/${siteId}/outages?limit=20${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    enabled: !!siteId,
  });
}

export function useDevices(siteId: string | undefined, enabled = true) {
  const client = useQueryClient();
  return useQuery({
    queryKey: keys.devices(siteId),
    queryFn: async () => {
      const r = await api<List<Device> & { old_count?: number }>(`/sites/${siteId}/devices`);
      client.setQueryData(keys.olderCount(siteId), r.old_count ?? 0);
      return r.items;
    },
    enabled: enabled && !!siteId,
    refetchInterval: 30_000,
  });
}

export function useMembers(circleId: string | undefined) {
  return useQuery({
    queryKey: keys.members(circleId),
    queryFn: async () => (await api<List<Member>>(`/circles/${circleId}/members`)).items,
    enabled: !!circleId,
  });
}
