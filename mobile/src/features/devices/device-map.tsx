import { useMemo, useRef, useState } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';

import type { SiteSummary } from '@/api/circles';
import type { Device, Member } from '@/api/overview';
import { Card, Icon, Text, type IconName } from '@/components/ui';
import { haptics } from '@/haptics';
import { useNow } from '@/hooks/use-now';
import { makeStyles, radius, space, touch, useTheme } from '@/theme';

import { boundsOf, layoutMap, type Point } from './map/layout';
import { MapLegend } from './map/legend';
import { MapView, type CentreLook, type ClusterLook, type MapViewHandle, type NodeLook } from './map/map-view';
import { deviceLink, gatewayLink, internetLink, PROBLEMS, presenceWord, problemsOf, toneColor, type LinkLook } from './map/status';
import { matches, ownerName, searchMatches, type Filter } from './model';

/** Faded: filtered out, someone else's while a person is picked, or not a problem in Show problems. */
const FADED = 0.25;
/** Offline devices dim a little, so the ones on the network stand out. */
const OFFLINE = 0.5;

/**
 * The network map (briefs.md section 2; Plan C): who shares the network, grouped by person, not
 * how it's wired. The router in the middle, the internet above, the agent's PC below, and each
 * person's devices around their avatar. Pinch, pan and double-tap zoom; Fit resets; Show problems
 * fades everything else and zooms onto what needs attention. Links carry measured numbers only.
 */
export function DeviceMap({
  devices,
  members,
  meId,
  filter,
  query = '',
  summary,
  gatewayIp,
  selectedId,
  onSelect,
  stale,
}: {
  devices: Device[];
  members: Member[];
  meId?: string;
  filter: Filter;
  /** The search under the title: devices that don't match fade back, like the filter. */
  query?: string;
  summary: SiteSummary | undefined;
  gatewayIp: string | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
  stale: boolean;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const now = useNow(30_000);
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));
  const map = useRef<MapViewHandle>(null);
  const [person, setPerson] = useState<string | null>(null);
  const [problemsOnly, setProblemsOnly] = useState(false);

  const layout = useMemo(() => layoutMap(devices, members, gatewayIp), [devices, members, gatewayIp]);
  const byId = new Map(devices.map((d) => [d.id, d]));
  const clusterOf = new Map(layout.nodes.map((n) => [n.id, n.cluster]));
  const problem = new Set(devices.filter((d) => problemsOf(d).length > 0).map((d) => d.id));

  const line = (l: LinkLook) => ({ color: toneColor(colors, l.tone), width: l.measured ? 2.5 : 1, dashed: l.broken });
  const faded = (d: Device) =>
    !matches(d, filter) ||
    !searchMatches(d, query) ||
    (!!person && clusterOf.get(d.id) !== person) ||
    (problemsOnly && !problem.has(d.id));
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
    nodes[n.id] = {
      id: d.id,
      name: d.display_name,
      type: d.device_type,
      ring: ring(d),
      opacity: opacity(d),
      badge: first ? { icon: PROBLEMS[first].icon, color: toneColor(colors, PROBLEMS[first].tone), word: PROBLEMS[first].word } : null,
      link: line(deviceLink(d, now, stale)),
      a11y: describe(d),
      selected: d.id === selectedId,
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
      opacity: problemsOnly || (person && person !== c.key) ? FADED : 1,
      a11y: `${c.name}, ${count}. ${c.key === person ? 'Showing only theirs; tap to show everyone' : 'Tap to show only theirs'}`,
    };
  }

  const routerDev = layout.router.id ? byId.get(layout.router.id) : undefined;
  const pcDev = layout.pc.id ? byId.get(layout.pc.id) : undefined;
  const gw = gatewayLink(summary, stale);
  const net = internetLink(summary, stale);
  const routerDown = gw.broken;
  const centreOpacity = (d: Device | undefined) => (d ? (faded(d) ? FADED : 1) : problemsOnly || person ? FADED : 1);
  const router: CentreLook = {
    ring: routerDown ? colors.red : stale ? colors.unlitRing : colors.green,
    opacity: centreOpacity(routerDev),
    a11y: routerDev ? describe(routerDev, `Router, ${routerDev.display_name}`) : undefined,
    selected: !!routerDev && routerDev.id === selectedId,
  };
  const internet: CentreLook = {
    ring: net.broken ? colors.red : colors.unlitRing,
    opacity: problemsOnly || person ? FADED : 1,
    link: { ...line(net), text: net.text, textColor: net.broken ? colors.red : colors.text },
  };
  const pc: CentreLook = {
    ring: stale ? colors.unlitRing : colors.green,
    opacity: centreOpacity(pcDev),
    link: { ...line(gw), text: gw.text, textColor: gw.broken ? colors.red : colors.text },
    a11y: pcDev ? describe(pcDev, `Agent PC, ${pcDev.display_name}`) : undefined,
    selected: !!pcDev && pcDev.id === selectedId,
  };

  const problemPoints: Point[] = [
    ...layout.nodes.filter((n) => problem.has(n.id)),
    ...(layout.router.id && problem.has(layout.router.id) ? [layout.router] : []),
    ...(layout.pc.id && problem.has(layout.pc.id) ? [layout.pc] : []),
  ];
  const toggleProblems = () => {
    haptics.tick();
    const on = !problemsOnly;
    setProblemsOnly(on);
    setPerson(null);
    const box = on ? boundsOf(problemPoints, 60) : null;
    if (box) map.current?.focus(box);
    else map.current?.fit();
  };

  const online = devices.filter((d) => d.online).length;
  const summaryLabel =
    (stale
      ? `Network map, agent offline. Router and ${devices.length} ${devices.length === 1 ? 'device' : 'devices'}`
      : `Network map. Router and ${online} ${online === 1 ? 'device' : 'devices'} online`) +
    `, grouped by ${layout.clusters.length === 1 ? 'one owner' : `${layout.clusters.length} owners`}` +
    (problem.size ? `, ${problem.size} with a problem` : '') +
    (net.broken ? ', internet down' : net.measured ? `, internet ${net.text}` : '') +
    '. Every device is also in the People and Status lists.';

  return (
    <Card style={styles.card}>
      <View style={styles.toolbar}>
        <ToolButton icon="search" label="Fit" onPress={() => map.current?.fit()} />
        <ToolButton
          icon="warning"
          label={problem.size ? `Show problems (${problem.size})` : 'No problems'}
          on={problemsOnly}
          disabled={!problem.size && !problemsOnly}
          onPress={toggleProblems}
        />
      </View>
      <View onLayout={onLayout}>
        {width ? (
          <MapView
            ref={map}
            layout={layout}
            width={width}
            nodes={nodes}
            clusters={clusters}
            router={router}
            internet={internet}
            pc={pc}
            onNode={onSelect}
            onCluster={(key) => {
              haptics.tick();
              setProblemsOnly(false);
              setPerson((p) => (p === key ? null : key));
            }}
          />
        ) : (
          <View style={styles.placeholder} />
        )}
      </View>
      <MapLegend stale={stale} />
      <Text role="footnote" color="text2" accessibilityLabel={summaryLabel}>
        Pinch or double-tap to zoom. Tap a person to see only their devices; dotted lines show whose
        devices are whose. It shows who shares this network, not how it’s wired: KinLAN can’t tell
        Wi-Fi from cable or see extenders.
      </Text>
    </Card>
  );
}

function ToolButton({
  icon,
  label,
  onPress,
  on,
  disabled,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  on?: boolean;
  disabled?: boolean;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={{ top: (touch.min - 34) / 2, bottom: (touch.min - 34) / 2 }}
      accessibilityRole={on === undefined ? 'button' : 'switch'}
      accessibilityLabel={label}
      accessibilityState={on === undefined ? { disabled } : { checked: on, disabled }}
      style={({ pressed }) => [styles.tool, on && styles.toolOn, pressed && styles.pressed, disabled && styles.disabled]}>
      <Icon name={icon} size={16} color={on ? colors.systemBackground : colors.text} weight={2.25} />
      <Text role="subheadline" strong={on} color={on ? 'systemBackground' : 'text'}>
        {label}
      </Text>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  card: { paddingHorizontal: space.s3, gap: space.s3 },
  placeholder: { height: touch.min * 6 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s2 },
  tool: {
    minHeight: 34,
    paddingHorizontal: space.s3,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s1 + 2,
    borderRadius: radius.pill,
    backgroundColor: colors.raised,
  },
  toolOn: { backgroundColor: colors.label },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.5 },
}));
