/** Alerts: open and resolved feeds by kind, bulk acknowledgement, and the tab badge count (Section 4.3). */
import { keepPreviousData, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { api } from './client';
import { useSiteSummary, useSites } from './circles';
import { useCurrentCircle, useSelectedSite } from './selection';
import { keys } from './keys';

type AlertType = 'new_device' | 'device_reported' | 'risky_port' | 'unreachable' | 'back_online' | 'high_latency' | 'packet_loss' | string;
/** The server maps each type to one of these (app/alerts.py KIND_OF); the app never re-derives it. */
export type AlertKind = 'internet' | 'speed' | 'devices' | 'security';
export type Alert = {
  id: string;
  site_id: string;
  type: AlertType;
  /** null only for a type this app version doesn't know yet. */
  kind: AlertKind | null;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  body: string;
  subject_ref: string | null;
  created_at: string;
  acked_at: string | null;
  acked_by: string | null;
  resolved_at: string | null;
};
/** Open alerts (not acknowledged, not resolved) per kind, whatever the list's filters. */
export type AlertCounts = Record<AlertKind | 'all', number>;
type Page = { items: Alert[]; next_cursor: string | null; counts: AlertCounts };

/** One feed, newest first, 30 at a time, optionally one kind; open alerts refresh every 15 s. */
export function useAlerts(siteId: string, status: 'open' | 'resolved', kind: AlertKind | 'all' = 'all') {
  return useInfiniteQuery({
    queryKey: keys.alertList(siteId, status, kind),
    queryFn: ({ pageParam }) =>
      api<Page>(
        `/sites/${siteId}/alerts?status=${status}&limit=30${kind === 'all' ? '' : `&kind=${kind}`}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    refetchInterval: status === 'open' ? 15_000 : false,
    placeholderData: keepPreviousData, // a new filter keeps the old rows until its own arrive
  });
}

/**
 * Acknowledge many open alerts of one site at once (owners and admins). The server skips device
 * alerts, ones already handled and ids from other sites, and says how many it acknowledged.
 */
export function useAcknowledgeMany(siteId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => api<{ acked: number }>(`/sites/${siteId}/alerts/ack`, { method: 'POST', body: { ids } }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: keys.alerts(siteId) });
      void client.invalidateQueries({ queryKey: keys.summary(siteId) });
    },
  });
}

/** Open alerts on the site the tabs show, for the Alerts tab badge. */
export function useOpenAlertCount(): number {
  const { circle } = useCurrentCircle();
  const sites = useSites(circle?.id);
  const site = useSelectedSite(sites.data);
  const summary = useSiteSummary(site?.id, !!site && site.status !== 'pending', 30_000);
  return summary.data?.open_alerts ?? 0;
}
