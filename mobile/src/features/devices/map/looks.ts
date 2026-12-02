/**
 * How each node, avatar and centre node looks, shared by the map card and the full-screen map.
 * The caller says what's faded (filters, search, a focused person); the rest is the device's own
 * state and its measured links.
 */
import type { SiteSummary } from '@/api/circles';
import type { Device } from '@/api/overview';
import type { Palette } from '@/theme';

import { ownerName } from '../model';
import type { MapLayout } from './layout';
import type { CentreLook, ClusterLook, NodeLook } from './map-view';
import { deviceLink, gatewayLink, internetLink, PROBLEMS, presenceWord, problemsOf, toneColor, type LinkLook } from './status';

/** Faded: filtered out, someone else's while a person is picked, or not a problem in Show problems. */
export const FADED = 0.25;
/** Offline devices dim a little, so the ones on the network stand out. */
const OFFLINE = 0.5;

/** The devices with at least one problem (a badge). */
export function problemIds(devices: Device[]): Set<string> {
  return new Set(devices.filter((d) => problemsOf(d).length > 0).map((d) => d.id));
}

export type MapLooks = {
  nodes: Record<string, NodeLook>;
  clusters: Record<string, ClusterLook>;
  router: CentreLook;
  internet: CentreLook;
  pc: CentreLook;
  /** The internet link, for the map's summary. */
  net: LinkLook;
};

export function mapLooks({
  layout,
  devices,
  colors,
  now,
  stale,
  summary,
  meId,
  selectedId,
  person,
  faded,
  narrowed,
  clusterFaded,
  measuringId = null,
  linkTextId = null,
}: {
  layout: MapLayout;
  devices: Device[];
  colors: Palette;
  now: number;
  stale: boolean;
  summary: SiteSummary | undefined;
  meId?: string;
  selectedId: string | null;
  /** The person (cluster key) in focus. */
  person: string | null;
  faded: (d: Device) => boolean;
  /** Only some devices are shown: the internet (and a centre node without a device) fade too. */
  narrowed: boolean;
  clusterFaded: (key: string) => boolean;
  /** The device whose ping test is running. */
  measuringId?: string | null;
  /** The device whose link says what it measured (the one in the peek). */
  linkTextId?: string | null;
}): MapLooks {
  const byId = new Map(devices.map((d) => [d.id, d]));
  const line = (l: LinkLook) => ({ color: toneColor(colors, l.tone), width: l.measured ? 2.5 : 1, dashed: l.broken });
  const opacity = (d: Device) => (faded(d) ? FADED : !stale && !d.online ? OFFLINE : 1);
  const ring = (d: Device) =>
    stale ? colors.unlitRing : d.needs_review ? colors.orange : d.online ? colors.green : colors.unlitRing;
  const describe = (d: Device, name = d.display_name) => {
    const link = deviceLink(d, now, stale);
    const status = [
      ...problemsOf(d).map((p) => PROBLEMS[p].word),
      presenceWord(d, stale),
      link.measured ? `ping ${link.text}` : null,
    ].filter(Boolean);
    return `${name}, ${ownerName(d) ?? 'Not sure yet'}, ${status.join(', ')}`;
  };

  const nodes: Record<string, NodeLook> = {};
  for (const n of layout.nodes) {
    const d = byId.get(n.id);
    if (!d) continue;
    const first = problemsOf(d)[0];
    const link = deviceLink(d, now, stale);
    const measuring = d.id === measuringId;
    nodes[n.id] = {
      id: d.id,
      name: d.display_name,
      type: d.device_type,
      ring: ring(d),
      opacity: opacity(d),
      badge: first ? { icon: PROBLEMS[first].icon, color: toneColor(colors, PROBLEMS[first].tone), word: PROBLEMS[first].word } : null,
      link: line(link),
      a11y: describe(d),
      selected: d.id === selectedId,
      measuring,
      linkText: measuring ? 'measuring…' : d.id === linkTextId && link.measured ? link.text : undefined,
    };
  }

  const clusters: Record<string, ClusterLook> = {};
  for (const c of layout.clusters) {
    const n = c.ids.length;
    const count = `${n} ${n === 1 ? 'device' : 'devices'}`;
    clusters[c.key] = {
      title: `${c.name} · ${n}`,
      me: c.key === meId,
      selected: c.key === person,
      opacity: clusterFaded(c.key) ? FADED : 1,
      a11y: `${c.name}, ${count}. ${c.key === person ? 'Showing only theirs; tap to show everyone' : 'Tap to show only theirs'}`,
    };
  }

  const routerDev = layout.router.id ? byId.get(layout.router.id) : undefined;
  const pcDev = layout.pc.id ? byId.get(layout.pc.id) : undefined;
  const gw = gatewayLink(summary, stale);
  const net = internetLink(summary, stale);
  const centreOpacity = (d: Device | undefined) => (d ? (faded(d) ? FADED : 1) : narrowed ? FADED : 1);
  const router: CentreLook = {
    ring: gw.broken ? colors.red : stale ? colors.unlitRing : colors.green,
    opacity: centreOpacity(routerDev),
    a11y: routerDev ? describe(routerDev, `Router, ${routerDev.display_name}`) : undefined,
    selected: !!routerDev && routerDev.id === selectedId,
  };
  const internet: CentreLook = {
    ring: net.broken ? colors.red : colors.unlitRing,
    opacity: narrowed ? FADED : 1,
    link: { ...line(net), text: net.text, textColor: net.broken ? colors.red : colors.text },
  };
  const pc: CentreLook = {
    ring: stale ? colors.unlitRing : colors.green,
    opacity: centreOpacity(pcDev),
    link: { ...line(gw), text: gw.text, textColor: gw.broken ? colors.red : colors.text },
    a11y: pcDev ? describe(pcDev, `Agent PC, ${pcDev.display_name}`) : undefined,
    selected: !!pcDev && pcDev.id === selectedId,
  };
  return { nodes, clusters, router, internet, pc, net };
}
