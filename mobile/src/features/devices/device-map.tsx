import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';

import type { SiteSummary } from '@/api/circles';
import type { Device, Member } from '@/api/overview';
import { Card, Icon, InfoButton, Text, type IconName } from '@/components/ui';
import { haptics } from '@/haptics';
import { useNow } from '@/hooks/use-now';
import { makeStyles, radius, space, touch, useTheme } from '@/theme';

import type { ViewPoint } from './map/handoff';
import { boundsOf, layoutMap, type Point } from './map/layout';
import { MapLegend } from './map/legend';
import { mapLooks, problemIds } from './map/looks';
import { MapView, type MapViewHandle } from './map/map-view';
import { matches, searchMatches, type Filter } from './model';

/** What the card hands to the full-screen map. */
export type ExpandState = { view: ViewPoint | null; person: string | null; problemsOnly: boolean };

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
  onExpand,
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
  /** Open the full-screen map, carrying the card's zoom and focus. */
  onExpand: (state: ExpandState) => void;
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
  const clusterOf = new Map(layout.nodes.map((n) => [n.id, n.cluster]));
  const problem = problemIds(devices);
  const { nodes, clusters, router, internet, pc, net } = mapLooks({
    layout,
    devices,
    colors,
    now,
    stale,
    summary,
    meId,
    selectedId,
    person,
    faded: (d: Device) =>
      !matches(d, filter) ||
      !searchMatches(d, query) ||
      (!!person && clusterOf.get(d.id) !== person) ||
      (problemsOnly && !problem.has(d.id)),
    narrowed: problemsOnly || !!person,
    clusterFaded: (key) => problemsOnly || (!!person && person !== key),
  });

  // Back from full screen: the card's own zoom starts over.
  useFocusEffect(
    useCallback(() => {
      map.current?.reset();
    }, []),
  );
  const expand = () => {
    haptics.tick();
    onExpand({ view: map.current?.view() ?? null, person, problemsOnly });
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
        <ToolButton icon="expand" label="Full screen" a11yLabel="Show the map full screen" onPress={expand} />
        <ToolButton icon="search" label="Fit" onPress={() => map.current?.fit()} />
        <ToolButton
          icon="warning"
          label={problem.size ? `Show problems (${problem.size})` : 'No problems'}
          on={problemsOnly}
          disabled={!problem.size && !problemsOnly}
          onPress={toggleProblems}
        />
      </View>
      <View onLayout={onLayout} accessibilityLabel={summaryLabel} accessibilityRole="summary">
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
            onEmptyTap={expand}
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
      <View style={styles.caption}>
        <Text role="footnote" color="text2" numberOfLines={1} shrink accessibilityLabel={MAP_HELP}>
          Pinch to zoom · tap a person
        </Text>
        <InfoButton
          topic="the map"
          title="The network map"
          icon="layers"
          sentence="The map shows who shares this network, not how it’s wired."
          bullets={[
            'Pinch or double-tap to zoom.',
            'Tap an empty part to open it full screen.',
            'Tap a person to see only their devices.',
            'Dotted lines show whose devices are whose.',
          ]}
          technical="KinLAN sees devices from the agent’s scans of this network, so it can’t tell Wi-Fi from cable or see extenders and switches between them."
        />
      </View>
    </Card>
  );
}

/** Everything the map card's one-line caption leaves to its info button, for screen readers. */
const MAP_HELP =
  'Pinch or double-tap to zoom, or tap an empty part to open it full screen. Tap a person to see only their devices; dotted lines show whose devices are whose. It shows who shares this network, not how it’s wired: KinLAN can’t tell Wi-Fi from cable or see extenders.';

export function ToolButton({
  icon,
  label,
  a11yLabel,
  onPress,
  on,
  disabled,
}: {
  icon: IconName;
  label: string;
  /** When the screen reader needs more than the visible word. */
  a11yLabel?: string;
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
      accessibilityLabel={a11yLabel ?? label}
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
  caption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.s2 },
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
