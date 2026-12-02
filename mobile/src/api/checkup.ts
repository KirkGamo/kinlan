/**
 * The Security Checkup (plan 2026-12-01-actionable-security): the checklist, ticking the manual
 * items, "Check again", and reporting or blocking a device. KinLAN never blocks a device itself:
 * the person blocks it on their router and the scans confirm it's gone.
 */
import { useMutation, useQueryClient, useQuery } from '@tanstack/react-query';

import { api } from './client';
import { useCommand, type Command, type DeviceDetail } from './devices';
import { keys } from './keys';

export type CheckupStatus = 'done' | 'attention' | 'unknown' | 'stale';
export type CheckupGroup = 'verified' | 'manual' | 'device';
/** The nine standing items; a reported device's key is `reported:{device_id}`. */
export type CheckupKey =
  | 'ports'
  | 'devices_reviewed'
  | 'upnp'
  | 'admin_http'
  | 'dns'
  | 'admin_password'
  | 'wifi_encryption'
  | 'wps'
  | 'firmware';

export type CheckupItem = {
  key: string;
  group: CheckupGroup;
  status: CheckupStatus;
  title: string;
  summary: string;
  /** Verified items: when the agent last checked. */
  checked_at: string | null;
  /** Manual items: who marked it done, and when. */
  ticked_by_name: string | null;
  ticked_at: string | null;
  /** Firmware: when it needs ticking again (90 days after). */
  due_at: string | null;
  /** The reported device, or a device with a risky service open. */
  device_id: string | null;
};

export type Checkup = {
  items: CheckupItem[];
  done: number;
  total: number;
  last_checked_at: string | null;
  /** The router's maker, from its MAC address. */
  router_vendor: string | null;
};

/** The site's Checkup; refreshes every 15 s while the screen is open (slower on Overview). */
export function useCheckup(siteId: string | undefined, everyMs = 15_000, enabled = true) {
  return useQuery({
    queryKey: keys.checkup(siteId),
    queryFn: () => api<Checkup>(`/sites/${siteId}/checkup`),
    enabled: enabled && !!siteId,
    refetchInterval: everyMs,
  });
}

/**
 * Mark a manual item as done, or not done yet (owners and admins). The row changes at once and
 * rolls back if the server refuses; the server's answer is the whole Checkup.
 */
export function useTick(siteId: string) {
  const client = useQueryClient();
  const key = keys.checkup(siteId);
  return useMutation({
    mutationFn: ({ item, done }: { item: string; done: boolean }) =>
      api<Checkup>(`/sites/${siteId}/checkup/${item}`, { method: 'PUT', body: { done } }),
    onMutate: async ({ item, done }) => {
      await client.cancelQueries({ queryKey: key });
      const before = client.getQueryData<Checkup>(key);
      if (before) {
        const items = before.items.map((i) =>
          i.key === item
            ? {
                ...i,
                status: (done ? 'done' : 'attention') as CheckupStatus,
                ticked_at: done ? new Date().toISOString() : null,
                ticked_by_name: done ? i.ticked_by_name : null,
                due_at: null,
              }
            : i,
        );
        client.setQueryData<Checkup>(key, { ...before, items, done: items.filter((i) => i.status === 'done').length });
      }
      return { before };
    },
    onError: (_error, _vars, ctx) => {
      if (ctx?.before) client.setQueryData(key, ctx.before);
    },
    onSuccess: (checkup) => client.setQueryData(key, checkup),
  });
}

/**
 * "Check again": one `security_check` command (the risky-port check plus UPnP, the router's HTTP
 * settings page and DNS), polled like the ping test. When the agent answers, the Checkup, the
 * devices and the site summary refresh.
 */
export function useRunSecurityCheck(siteId: string) {
  const client = useQueryClient();
  const start = useMutation({
    mutationFn: () => api<Command>(`/sites/${siteId}/commands`, { method: 'POST', body: { type: 'security_check' } }),
  });
  const command = useCommand(start.data?.id ?? null);
  const status = command.data?.status ?? start.data?.status;
  const finished = status === 'done' || status === 'failed' || status === 'expired';
  return {
    run: () => start.mutate(undefined),
    /** This run's command, so a screen can react once per run. */
    commandId: start.data?.id ?? null,
    running: start.isPending || (start.isSuccess && !finished),
    status,
    /** Why it didn't finish, or why it couldn't start. */
    error:
      start.error?.message ??
      (status === 'expired'
        ? 'The agent didn’t pick this up. Is the agent PC on?'
        : status === 'failed'
          ? String(command.data?.result?.error ?? 'The agent didn’t finish the checks. Try again in a moment.')
          : null),
    refresh: () => {
      void client.invalidateQueries({ queryKey: keys.checkup(siteId) });
      void client.invalidateQueries({ queryKey: keys.devices(siteId) });
      void client.invalidateQueries({ queryKey: keys.summary(siteId) });
    },
  };
}

/** After a report or a block: the device, the site's devices, the Checkup and alerts refresh. */
function useDeviceChange(deviceId: string, siteId: string) {
  const client = useQueryClient();
  return {
    onSuccess: (detail: DeviceDetail) => client.setQueryData(keys.device(deviceId), detail),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: keys.device(deviceId) });
      void client.invalidateQueries({ queryKey: keys.site(siteId) }); // devices, checkup, summary, alerts
    },
  };
}

/** "I don't recognise this": any member. The owners and admins get one alert. */
export function useReportDevice(deviceId: string, siteId: string) {
  const change = useDeviceChange(deviceId, siteId);
  return useMutation({
    mutationFn: () => api<DeviceDetail>(`/devices/${deviceId}/report`, { method: 'POST' }),
    ...change,
  });
}

/**
 * "I've blocked it" (true) or Undo (false): records what the person did on their router. Owners
 * and admins. The scans then confirm the device is gone (block_state).
 */
export function useBlockDevice(deviceId: string, siteId: string) {
  const change = useDeviceChange(deviceId, siteId);
  return useMutation({
    mutationFn: (blocked: boolean) => api<DeviceDetail>(`/devices/${deviceId}/block`, { method: 'POST', body: { blocked } }),
    ...change,
  });
}
