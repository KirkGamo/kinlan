/**
 * Where everything sits on the network map, in map units (dp at 1:1). Pure: no React, no theme,
 * so it can be reasoned about and tested on its own.
 *
 * The router is in the middle, the internet above it and the agent's PC below, both in a clear
 * channel down the centre. Devices cluster around their owner's avatar: one cluster per member,
 * then "Shared" and "Not sure yet". Clusters sit in two sectors, right and left of the router,
 * each one taking room in proportion to its device count (the lighter side takes the next
 * cluster). Up to 8 devices ring their avatar; more draw a compact grid beside it. Every device
 * gets a place, so nothing folds into "+N more"; the view scales the whole map to fit.
 */
import type { Device } from '@/api/overview';

export type MapDevice = Pick<Device, 'id' | 'ip' | 'is_agent' | 'owner' | 'owner_set'>;
export type MapMember = { user_id: string; display_name: string };

export type Point = { x: number; y: number };
export type Box = { x0: number; y0: number; x1: number; y1: number };
export type ClusterKind = 'member' | 'shared' | 'unsure';

export type PlacedNode = Point & { id: string; cluster: string };
export type PlacedCluster = Point & {
  key: string;
  kind: ClusterKind;
  name: string;
  /** Its devices, in drawing order. */
  ids: string[];
  /** Everything the cluster draws, its title included. */
  box: Box;
  /** The title's baseline, above the devices. */
  titleY: number;
  /** Centre-to-centre distance between neighbouring devices: how much room a label has. */
  pitch: number;
  grid: boolean;
};
export type MapLayout = {
  width: number;
  height: number;
  router: Point & { id: string | null };
  internet: Point;
  pc: Point & { id: string | null };
  clusters: PlacedCluster[];
  nodes: PlacedNode[];
};

/** Sizes in map units. */
export const GEO = {
  node: 16, // device node radius
  avatar: 18,
  router: 24,
  pitch: 52, // grid cell: a 32-unit node and room around it
  ringSmall: 52, // ring radius for up to 4 devices
  ringLarge: 64, // ... and for 5 to 8
  gap: 48, // the clear channel either side of the router's vertical line
  margin: 16,
  title: 22, // the cluster's title above it
  label: 16, // a device label under its node
  labelHalf: 26, // how far a label may reach past its node, either side
  between: 24, // between stacked clusters
} as const;

/** More devices than this in one cluster draw a grid instead of a ring. */
export const RING_MAX = 8;

type Shape = { ids: string[]; at: Point[]; box: Box; pitch: number; grid: boolean };
type Group = { key: string; kind: ClusterKind; name: string; ids: string[] };

/** Who each device belongs to, in the map's order: members as listed, then Shared, then Not sure yet. */
export function groupByOwner(devices: MapDevice[], members: MapMember[]): Group[] {
  const groups: Group[] = members.map((m) => ({ key: m.user_id, kind: 'member', name: m.display_name, ids: [] }));
  const byKey = new Map(groups.map((g) => [g.key, g]));
  const shared: Group = { key: 'shared', kind: 'shared', name: 'Shared', ids: [] };
  const unsure: Group = { key: 'unsure', kind: 'unsure', name: 'Not sure yet', ids: [] };
  for (const d of devices) {
    if (d.owner) {
      let g = byKey.get(d.owner.user_id);
      if (!g) {
        // An owner who has since left the Circle still gets their own cluster.
        g = { key: d.owner.user_id, kind: 'member', name: d.owner.display_name, ids: [] };
        byKey.set(g.key, g);
        groups.push(g);
      }
      g.ids.push(d.id);
    } else if (d.owner_set) {
      shared.ids.push(d.id);
    } else {
      unsure.ids.push(d.id);
    }
  }
  return [...groups, shared, unsure].filter((g) => g.ids.length > 0);
}

/**
 * One cluster around its avatar at (0, 0). `out` is +1 on the right of the router and -1 on the
 * left: a ring leaves a gap where its trunk comes in from the router, and a grid sits on the
 * outer side of its avatar.
 */
function shape(ids: string[], out: 1 | -1): Shape {
  const n = ids.length;
  const { node, avatar, pitch: p, label, labelHalf, title } = GEO;
  if (n <= RING_MAX) {
    const r = n <= 4 ? GEO.ringSmall : GEO.ringLarge;
    const inward = out === 1 ? Math.PI : 0; // towards the router
    const at = ids.map((_, j) => {
      const a = inward + (2 * Math.PI * (j + 0.5)) / n;
      return { x: r * Math.cos(a), y: r * Math.sin(a) };
    });
    const reach = r + node;
    return {
      ids,
      at,
      box: { x0: -reach - labelHalf, y0: -reach - title, x1: reach + labelHalf, y1: reach + label },
      pitch: n === 1 ? 2 * r : 2 * r * Math.sin(Math.PI / n),
      grid: false,
    };
  }
  // Narrow and tall rather than square: the map's width is what limits how large it draws.
  const cols = Math.min(5, Math.max(3, Math.ceil(Math.sqrt(n))));
  const rows = Math.ceil(n / cols);
  const start = avatar + 10; // the grid's inner edge, beside the avatar
  const at = ids.map((_, j) => {
    const c = j % cols;
    const r = Math.floor(j / cols);
    return { x: out * (start + p / 2 + c * p), y: (r - (rows - 1) / 2) * p };
  });
  const inner = -avatar - 6;
  const outer = start + cols * p + labelHalf / 2;
  const half = (rows * p) / 2;
  return {
    ids,
    at,
    box: {
      x0: out === 1 ? inner : -outer,
      x1: out === 1 ? outer : -inner,
      y0: -half - title,
      y1: half + label / 2,
    },
    pitch: p,
    grid: true,
  };
}

/** Lays out the whole map. `devices` is every device on the site; `gatewayIp` picks the router. */
export function layoutMap(devices: MapDevice[], members: MapMember[], gatewayIp: string | null): MapLayout {
  const router = devices.find((d) => !!gatewayIp && d.ip === gatewayIp) ?? null;
  const pc = devices.find((d) => d.is_agent && d !== router) ?? null;
  const rest = devices.filter((d) => d !== router && d !== pc);
  const groups = groupByOwner(rest, members);

  // Two sectors: each cluster goes to the lighter side (by height), the right on a tie, so the
  // sides fill evenly and sector size follows device count.
  type Placed = { g: Group; s: Shape; out: 1 | -1 };
  const sides: Record<'right' | 'left', Placed[]> = { right: [], left: [] };
  const height: Record<'right' | 'left', number> = { right: 0, left: 0 };
  for (const g of groups) {
    const side = height.right <= height.left ? 'right' : 'left';
    const out = side === 'right' ? 1 : -1;
    const s = shape(g.ids, out);
    sides[side].push({ g, s, out });
    height[side] += s.box.y1 - s.box.y0 + (sides[side].length > 1 ? GEO.between : 0);
  }
  const tallest = Math.max(height.right, height.left);

  // Router at (0, 0) for now; everything moves into positive space at the end.
  const clusters: PlacedCluster[] = [];
  const nodes: PlacedNode[] = [];
  for (const side of ['right', 'left'] as const) {
    let y = -height[side] / 2;
    for (const { g, s, out } of sides[side]) {
      // The box's inner edge meets the central channel.
      const cx = out === 1 ? GEO.gap - s.box.x0 : -GEO.gap - s.box.x1;
      const cy = y - s.box.y0;
      clusters.push({
        key: g.key,
        kind: g.kind,
        name: g.name,
        ids: g.ids,
        x: cx,
        y: cy,
        box: { x0: cx + s.box.x0, y0: cy + s.box.y0, x1: cx + s.box.x1, y1: cy + s.box.y1 },
        titleY: cy + s.box.y0 + GEO.title - 8,
        pitch: s.pitch,
        grid: s.grid,
      });
      s.at.forEach((p, i) => nodes.push({ id: s.ids[i], cluster: g.key, x: cx + p.x, y: cy + p.y }));
      y += s.box.y1 - s.box.y0 + GEO.between;
    }
  }

  // The internet near the top of the clusters and the PC near the bottom, in the channel.
  const reach = Math.max(110, tallest / 2 - 20);
  const internet = { x: 0, y: -reach };
  const pcAt = { x: 0, y: reach };

  // Bounds: clusters, plus the centre nodes with their labels.
  const half: number = GEO.gap; // a centre label stays inside the channel
  let x0 = -half;
  let x1 = half;
  let y0 = internet.y - GEO.node - GEO.label - 4; // its name sits above it
  let y1 = pcAt.y + GEO.node + GEO.label + 4;
  for (const c of clusters) {
    x0 = Math.min(x0, c.box.x0);
    x1 = Math.max(x1, c.box.x1);
    y0 = Math.min(y0, c.box.y0);
    y1 = Math.max(y1, c.box.y1);
  }
  const dx = GEO.margin - x0;
  const dy = GEO.margin - y0;
  const move = <T extends Point>(p: T): T => ({ ...p, x: p.x + dx, y: p.y + dy });
  return {
    width: Math.ceil(x1 - x0 + 2 * GEO.margin),
    height: Math.ceil(y1 - y0 + 2 * GEO.margin),
    router: { x: dx, y: dy, id: router?.id ?? null },
    internet: move(internet),
    pc: { ...move(pcAt), id: pc?.id ?? null },
    clusters: clusters.map((c) => ({
      ...move(c),
      titleY: c.titleY + dy,
      box: { x0: c.box.x0 + dx, y0: c.box.y0 + dy, x1: c.box.x1 + dx, y1: c.box.y1 + dy },
    })),
    nodes: nodes.map(move),
  };
}

/** The smallest box around some points, padded by `pad`. */
export function boundsOf(points: Point[], pad: number): Box | null {
  if (!points.length) return null;
  let b: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const p of points) b = { x0: Math.min(b.x0, p.x), y0: Math.min(b.y0, p.y), x1: Math.max(b.x1, p.x), y1: Math.max(b.y1, p.y) };
  return { x0: b.x0 - pad, y0: b.y0 - pad, x1: b.x1 + pad, y1: b.y1 + pad };
}
