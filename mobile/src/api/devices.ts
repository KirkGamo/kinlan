/** One device: detail, edits and ping tests (plan, Section 4.3, Devices and Commands). */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { api } from './client';
import type { Device, DeviceType, LastPing, Member } from './overview';
import { keys } from './keys';

export type PingTest = {
  id: string;
  ts: string;
  sent: number;
  received: number;
  loss_pct: number;
  min_ms: number | null;
  avg_ms: number | null;
  max_ms: number | null;
  jitter_ms: number | null;
};
/** An open port; `info` marks a web admin page (80, 8080), shown but not counted as a risk. */
type PortFinding = { port: number; service: string; first_seen_at: string; last_seen_at: string; info: boolean };
export type DeviceDetail = Device & { risky_ports: PortFinding[]; last_ping_test: PingTest | null };

type CommandStatus = 'pending' | 'running' | 'done' | 'failed' | 'expired';
export type Command = {
  id: string;
  type: string;
  status: CommandStatus;
  result: Record<string, unknown> | null;
  created_at: string;
  finished_at: string | null;
};

type DevicePatch = {
  custom_name?: string | null;
  device_type?: DeviceType;
  owner_user_id?: string | null;
  trusted?: boolean;
};

/**
 * One device's detail. While it loads, the row the sheet was opened from stands in (the list
 * already has its name, type, addresses and status), so the sheet opens complete; only the ports
 * and the last ping test wait for the detail.
 */
export function useDevice(deviceId: string | null, siteId?: string) {
  const client = useQueryClient();
  return useQuery({
    queryKey: keys.device(deviceId),
    queryFn: () => api<DeviceDetail>(`/devices/${deviceId}`),
    enabled: !!deviceId,
    placeholderData: () => {
      const row = client.getQueryData<Device[]>(keys.devices(siteId))?.find((d) => d.id === deviceId);
      return row ? { ...row, risky_ports: [], last_ping_test: null } : undefined;
    },
  });
}

/**
 * Edit a device. The change shows at once in the sheet and the list (optimistic) and rolls back
 * if the server refuses; then the list and the Overview counts refresh from the server.
 * `members` names the new owner in the meantime.
 */
export function useUpdateDevice(deviceId: string, siteId: string, members: Member[] = []) {
  const client = useQueryClient();
  const detailKey = keys.device(deviceId);
  const listKey = keys.devices(siteId);
  return useMutation({
    mutationFn: (patch: DevicePatch) =>
      api<DeviceDetail>(`/devices/${deviceId}`, { method: 'PATCH', body: patch }),
    onMutate: async (patch) => {
      await Promise.all([client.cancelQueries({ queryKey: detailKey }), client.cancelQueries({ queryKey: listKey })]);
      const detail = client.getQueryData<DeviceDetail>(detailKey);
      const list = client.getQueryData<Device[]>(listKey);
      const apply = <T extends Device>(d: T): T => applyPatch(d, patch, members);
      if (detail) client.setQueryData<DeviceDetail>(detailKey, apply(detail));
      if (list) client.setQueryData<Device[]>(listKey, list.map((d) => (d.id === deviceId ? apply(d) : d)));
      return { detail, list };
    },
    onError: (_error, _patch, before) => {
      if (before?.detail) client.setQueryData(detailKey, before.detail);
      if (before?.list) client.setQueryData(listKey, before.list);
    },
    onSuccess: (detail) => {
      client.setQueryData(detailKey, detail);
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: keys.site(siteId) });
    },
  });
}

export type DeviceReview = { device_ids: string[]; trusted?: boolean; owner_user_id?: string | null };

/**
 * Several devices at once (#96: 37 new ones, a sheet each): mark them trusted and/or say whose
 * they are, in one request. Refreshes the site (its devices, summary and alerts) afterwards.
 */
export function useReviewDevices(siteId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: DeviceReview) =>
      api<{ updated: number }>(`/sites/${siteId}/devices/review`, { method: 'POST', body }),
    onSettled: (_data, _error, body) => {
      void client.invalidateQueries({ queryKey: keys.site(siteId) });
      for (const id of body.device_ids) void client.invalidateQueries({ queryKey: keys.device(id) });
    },
  });
}

/** What the server will return, as far as the app can tell before it answers. */
function applyPatch<T extends Device>(d: T, patch: DevicePatch, members: Member[]): T {
  const next: T = { ...d };
  if ('custom_name' in patch) {
    next.custom_name = patch.custom_name ?? null;
    if (patch.custom_name) next.display_name = patch.custom_name; // a cleared name waits for the server
  }
  if (patch.device_type) next.device_type = patch.device_type;
  if ('owner_user_id' in patch) {
    const m = members.find((x) => x.user_id === patch.owner_user_id);
    next.owner = m ? { user_id: m.user_id, display_name: m.display_name } : null;
  }
  if (patch.trusted != null) {
    next.trusted = patch.trusted;
    if (patch.trusted) next.needs_review = false;
  }
  return next;
}

export const PING_COUNT = 5;

export function useStartPing(siteId: string, deviceId: string) {
  return useMutation({
    mutationFn: () =>
      api<Command>(`/sites/${siteId}/commands`, {
        method: 'POST',
        body: { type: 'ping_test', params: { device_id: deviceId, count: PING_COUNT } },
      }),
  });
}

/** Polls a command each second until it finishes, fails or expires. */
export function useCommand(commandId: string | null) {
  return useQuery({
    queryKey: keys.command(commandId),
    queryFn: () => api<Command>(`/commands/${commandId}`),
    enabled: !!commandId,
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s === 'done' || s === 'failed' || s === 'expired' ? false : 1_000;
    },
  });
}

/**
 * A ping test on any device of the site, one at a time (the full-screen map's peek card): start
 * it with the device's id, then the command is polled until it finishes. When the result is in,
 * the device list's last ping follows it at once, so the map's link takes its colour without
 * waiting for the next refresh; then the list, the device and its history refresh from the server.
 */
export function usePingDevice(siteId: string) {
  const client = useQueryClient();
  const start = useMutation({
    mutationFn: (deviceId: string) =>
      api<Command>(`/sites/${siteId}/commands`, {
        method: 'POST',
        body: { type: 'ping_test', params: { device_id: deviceId, count: PING_COUNT } },
      }),
  });
  const command = useCommand(start.data?.id ?? null);
  const status = command.data?.status ?? start.data?.status;
  const finished = status === 'done' || status === 'failed' || status === 'expired';
  const deviceId = start.variables ?? null;
  const result = status === 'done' ? (command.data?.result as Partial<PingTest> | null) : null;
  const finishedAt = command.data?.finished_at ?? null;
  useEffect(() => {
    if (!deviceId || !finished) return;
    if (result && result.received != null) {
      const last: LastPing = {
        ts: result.ts ?? finishedAt ?? new Date().toISOString(),
        received: result.received,
        loss_pct: result.loss_pct ?? 0,
        avg_ms: result.avg_ms ?? null,
      };
      client.setQueryData<Device[]>(keys.devices(siteId), (list) =>
        list?.map((d) => (d.id === deviceId ? { ...d, last_ping: last } : d)),
      );
    }
    void client.invalidateQueries({ queryKey: keys.devices(siteId) });
    void client.invalidateQueries({ queryKey: keys.device(deviceId) });
    void client.invalidateQueries({ queryKey: keys.pingTests(deviceId) });
  }, [client, siteId, deviceId, finished, result, finishedAt]);
  return {
    run: (id: string) => start.mutate(id),
    /** The device the last ping was for. */
    deviceId,
    running: start.isPending || (start.isSuccess && !finished),
    status,
    result,
    error: start.isError
      ? start.error.message
      : finished && status !== 'done'
        ? 'The ping test didn’t finish. Try again in a moment.'
        : null,
  };
}

/** What the agent's port check returns (agent portcheck.py, PortCheck.to_dict). */
export type PortCheckResult = {
  ports: number[];
  macs: string[];
  open: { mac: string; port: number; service: string }[];
  duration_ms: number;
};
const INFO_PORTS = new Set([80, 8080]);
export const isRiskyPort = (port: number) => !INFO_PORTS.has(port);

/**
 * Run the agent's risky-port check on one device, or on every device (no `deviceId`), and wait
 * for the result; when it's in, the devices, the device and the site summary refresh.
 */
export function usePortCheck(siteId: string, deviceId?: string) {
  const client = useQueryClient();
  const start = useMutation({
    mutationFn: () =>
      api<Command>(`/sites/${siteId}/commands`, {
        method: 'POST',
        body: { type: 'port_check', params: deviceId ? { device_id: deviceId } : {} },
      }),
  });
  const command = useCommand(start.data?.id ?? null);
  const status = command.data?.status ?? start.data?.status;
  const finished = status === 'done' || status === 'failed' || status === 'expired';
  return {
    run: () => start.mutate(undefined),
    running: start.isPending || (start.isSuccess && !finished),
    status,
    result: status === 'done' ? (command.data?.result as PortCheckResult | null) : null,
    error: start.error?.message ?? (finished && status !== 'done' ? String(command.data?.result?.error ?? 'The agent didn’t finish the check.') : null),
    refresh: () => {
      void client.invalidateQueries({ queryKey: keys.devices(siteId) });
      void client.invalidateQueries({ queryKey: keys.summary(siteId) });
      if (deviceId) void client.invalidateQueries({ queryKey: keys.device(deviceId) });
    },
  };
}

/** A device's ping tests, newest first, 5 at a time (server GET /devices/{id}/ping-tests). */
export function usePingTests(deviceId: string) {
  return useInfiniteQuery({
    queryKey: keys.pingTests(deviceId),
    queryFn: ({ pageParam }) =>
      api<{ items: PingTest[]; next_cursor: string | null }>(
        `/devices/${deviceId}/ping-tests?limit=5${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`,
      ),
    initialPageParam: '',
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
}

/**
 * Older devices (not seen for 30 days, 7 for a private address): left out of the list, counted
 * by `useOlderCount`, and loaded only when someone asks ("Show N older devices").
 */
export function useOlderCount(siteId: string) {
  return (
    useQuery({
      queryKey: keys.olderCount(siteId),
      queryFn: () => 0, // never runs: the device list fills it in
      enabled: false,
    }).data ?? 0
  );
}

export function useOlderDevices(siteId: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.olderDevices(siteId),
    queryFn: async () =>
      (await api<{ items: Device[] }>(`/sites/${siteId}/devices?include_old=true`)).items.filter((d) => d.old),
    enabled,
  });
}

/**
 * Forget a device (owners and admins): the server deletes it with its history and resolves its
 * alerts. It leaves the lists at once; then the site (devices, summary, alerts) refreshes.
 */
export function useForgetDevice(deviceId: string, siteId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>(`/devices/${deviceId}`, { method: 'DELETE' }),
    onSuccess: () => {
      const drop = (list: Device[] | undefined) => list?.filter((d) => d.id !== deviceId);
      client.setQueryData<Device[]>(keys.devices(siteId), drop);
      client.setQueryData<Device[]>(keys.olderDevices(siteId), drop);
      client.removeQueries({ queryKey: keys.device(deviceId), exact: true });
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: keys.site(siteId) });
    },
  });
}
