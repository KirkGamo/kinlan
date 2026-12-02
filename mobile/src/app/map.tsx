import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { useSiteSummary, type Circle, type Site } from '@/api/circles';
import { usePingDevice } from '@/api/devices';
import { useDevices, useMembers, type Device } from '@/api/overview';
import { useTabData } from '@/api/selection';
import { useMe } from '@/api/session';
import { Button, Chips, ErrorCard, Icon, Loader, SearchField, Text } from '@/components/ui';
import { ToolButton } from '@/features/devices/device-map';
import { StaleNote } from '@/features/devices/device-list';
import { DeviceSheet } from '@/features/devices/device-sheet';
import { MAP_FILTERS, mapMatches, type MapFilter } from '@/features/devices/map/filters';
import { readHandoff } from '@/features/devices/map/handoff';
import { boundsOf, layoutMap, type Point } from '@/features/devices/map/layout';
import { mapLooks, problemIds } from '@/features/devices/map/looks';
import { searchMatches } from '@/features/devices/model';
import { MapView, type MapViewHandle } from '@/features/devices/map/map-view';
import { allowRotation, lockPortrait } from '@/features/devices/map/orientation';
import { PeekCard } from '@/features/devices/map/peek';
import { isStale } from '@/features/overview/model';
import { haptics } from '@/haptics';
import { useNow } from '@/hooks/use-now';
import { makeStyles, motion, radius, space, touch, useTheme } from '@/theme';

/** A drag down on the top bar past this (or a quick flick) closes the map. */
const CLOSE_DRAG = 120;
const CLOSE_FLICK = 800;
/** The people chip that clears the focus. */
const ALL = '__all__';

function close() {
  if (router.canGoBack()) router.back();
  else router.replace('/devices');
}

/**
 * The full-screen map (plan 2026-12-03-expandable-map): the Devices map edge to edge, over the
 * tab bar. It opens from the map card with the card's zoom and focus, and closes with the close
 * button, a swipe down on the top bar, or Back. Only this screen turns with the phone.
 */
export default function MapScreen() {
  const insets = useSafeAreaInsets();
  const { site: siteId } = useLocalSearchParams<{ site?: string }>();
  const tab = useTabData();

  // Only this screen rotates: unlocked while it's in front, portrait again as it goes.
  useFocusEffect(
    useCallback(() => {
      allowRotation();
      return lockPortrait;
    }, []),
  );

  if (tab.state !== 'ready') {
    return (
      <Shell>
        {tab.state === 'loading' ? <Loader label="Loading" /> : <ErrorCard message={tab.message} onRetry={tab.retry} />}
      </Shell>
    );
  }
  const site = tab.sites.find((s) => s.id === siteId) ?? tab.site;
  if (!site || site.status === 'pending') {
    return (
      <Shell>
        <Text role="body" color="text2" align="center">
          The map shows up after the agent’s first scan on this site.
        </Text>
      </Shell>
    );
  }
  return (
    <FullMap key={site.id} circle={tab.circle} site={site} canManage={tab.canManage} bottomInset={insets.bottom} />
  );
}

/** The top bar and a centred message: loading, an error, or no map yet. */
function Shell({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.screen}>
      <TopBar title="Network map" />
      <View style={styles.center}>{children}</View>
    </View>
  );
}

function TopBar({ title, children }: { title: string; children?: ReactNode }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.top, { paddingTop: insets.top + space.s2, paddingLeft: insets.left + space.s3, paddingRight: insets.right + space.s3 }]}>
      <View style={styles.bar}>
        <Pressable
          onPress={close}
          hitSlop={(touch.min - 36) / 2}
          accessibilityRole="button"
          accessibilityLabel="Close the map"
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
          <Icon name="xmark" size={18} color={colors.text} weight={2.25} />
        </Pressable>
        <Text role="headline" accessibilityRole="header" numberOfLines={1} shrink>
          {title}
        </Text>
        <View style={styles.tools}>{children}</View>
      </View>
    </View>
  );
}

function FullMap({ circle, site, canManage, bottomInset }: { circle: Circle; site: Site; canManage: boolean; bottomInset: number }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const reduce = useReducedMotion();
  const insets = useSafeAreaInsets();
  const devices = useDevices(site.id);
  const members = useMembers(circle.id);
  const summary = useSiteSummary(site.id, true, 15_000);
  const now = useNow(10_000);
  const meId = useMe().data?.id;
  const stale = summary.data ? isStale(summary.data, now) : false;

  // What the card was showing, read once as the map opens.
  const [handoff] = useState(() => readHandoff(site.id));
  const [person, setPerson] = useState<string | null>(handoff?.person ?? null);
  const [query, setQuery] = useState(handoff?.query ?? '');
  const [filter, setFilter] = useState<MapFilter>(handoff?.filter ?? 'all');
  const [peekId, setPeekId] = useState<string | null>(null);
  const [sheetId, setSheetId] = useState<string | null>(null);
  const map = useRef<MapViewHandle>(null);
  const [area, setArea] = useState<{ width: number; height: number } | null>(null);
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setArea({ width: Math.round(width), height: Math.round(height) });
  };

  const ping = usePingDevice(site.id);
  const pingingId = ping.running ? ping.deviceId : null;
  const pingDone = !ping.running && ping.status != null;
  const received = ping.result?.received;
  useEffect(() => {
    if (!pingDone) return;
    if (ping.status === 'done' && received) haptics.confirm();
    else haptics.reject();
  }, [pingDone, ping.status, received]);

  const list = useMemo(() => devices.data ?? [], [devices.data]);
  const memberList = useMemo(() => members.data ?? [], [members.data]);
  const layout = useMemo(() => layoutMap(list, memberList, site.gateway_ip), [list, memberList, site.gateway_ip]);
  const clusterOf = new Map(layout.nodes.map((n) => [n.id, n.cluster]));
  const byId = new Map(list.map((d) => [d.id, d]));
  const peek = peekId ? byId.get(peekId) : undefined;

  // Search and filter chips: matches stay bright, the rest dims; a focused person dims the others.
  const problems = problemIds(list);
  const shows = (d: Device) => mapMatches(d, filter, problems) && searchMatches(d, query);
  const filtering = filter !== 'all' || query.trim().length > 0;
  const matchPoints: Point[] = [
    ...layout.nodes.filter((n) => {
      const d = byId.get(n.id);
      return !!d && shows(d);
    }),
    ...[layout.router, layout.pc].filter((p) => {
      const d = p.id ? byId.get(p.id) : undefined;
      return !!d && shows(d);
    }),
  ];
  const noMatch = filtering && matchPoints.length === 0;
  const hasMatch = (key: string) => layout.clusters.find((c) => c.key === key)?.ids.some((id) => shows(byId.get(id)!)) ?? false;

  const looks = mapLooks({
    layout,
    devices: list,
    colors,
    now,
    stale,
    summary: summary.data,
    meId,
    selectedId: peekId,
    person,
    faded: (d: Device) => !shows(d) || (!!person && clusterOf.get(d.id) !== person),
    narrowed: filtering || !!person,
    clusterFaded: (key) => (!!person && person !== key) || (filtering && !hasMatch(key)),
    measuringId: pingingId,
    linkTextId: peekId,
  });

  // Focus on a person: zoom to their cluster and dim the rest; again (or All) shows everyone.
  const focusPerson = (key: string | null) => {
    haptics.tick();
    map.current?.nudge();
    setPerson(key);
    const c = key ? layout.clusters.find((x) => x.key === key) : undefined;
    if (c) map.current?.focus(c.box);
    else map.current?.fit();
  };
  const focused = person ? layout.clusters.find((c) => c.key === person) : undefined;
  const focusWords = !focused
    ? ''
    : focused.kind === 'shared'
      ? 'Showing shared devices'
      : focused.kind === 'unsure'
        ? 'Showing devices nobody has claimed yet'
        : `Showing ${focused.name}’s devices`;
  const people = [{ key: ALL, label: 'All' }, ...layout.clusters.map((c) => ({ key: c.key, label: c.name }))];

  const fitResults = () => {
    const box = boundsOf(matchPoints, 60);
    if (box) map.current?.focus(box);
  };
  const clearFilters = () => {
    setQuery('');
    setFilter('all');
    map.current?.fit();
  };
  const win = useWindowDimensions();
  const wide = win.width > win.height; // landscape: search and filters share a row

  const closePeek = () => {
    const id = peekId;
    setPeekId(null);
    // The screen reader goes back to the node the card was about.
    if (id) setTimeout(() => map.current?.focusNode(id), motion.small);
  };

  // A drag down on the top bar closes the map; short of the threshold it springs back.
  const drag = useSharedValue(0);
  const swipe = usePanGesture({
    activeOffsetY: 10,
    failOffsetX: [-24, 24],
    onUpdate: (e) => {
      'worklet';
      drag.set(Math.max(0, e.translationY));
    },
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY > CLOSE_DRAG || e.velocityY > CLOSE_FLICK) {
        scheduleOnRN(close);
        return;
      }
      drag.set(reduce ? 0 : withSpring(0, motion.spring.standard));
    },
  });
  const dragged = useAnimatedStyle(() => ({ transform: [{ translateY: drag.get() }] }));

  let body: ReactNode;
  if (devices.isPending || members.isPending) {
    body = (
      <View style={styles.center}>
        <Loader label="Loading devices" />
      </View>
    );
  } else if (devices.isError || members.isError) {
    body = (
      <View style={styles.center}>
        <ErrorCard
          message={(devices.error ?? members.error)?.message ?? ''}
          onRetry={() => {
            void devices.refetch();
            void members.refetch();
          }}
        />
      </View>
    );
  } else if (!list.length) {
    body = (
      <View style={styles.center}>
        <Text role="body" color="text2" align="center">
          No devices found yet. The agent scans the network every few minutes.
        </Text>
      </View>
    );
  } else {
    body = area ? (
      <MapView
        ref={map}
        layout={layout}
        width={area.width}
        height={area.height}
        initial={handoff?.view}
        // The one decorative motion (DESIGN.md): never under Reduce Motion, nor while the agent
        // is offline (stale data stays still and grey); held while a peek is open.
        drift={!reduce && !stale}
        still={!!peekId}
        {...looks}
        onNode={(id) => {
          haptics.tick();
          setPeekId(id);
        }}
        onCluster={(key) => focusPerson(person === key ? null : key)}
        onEmptyTap={() => {
          if (peekId) closePeek();
        }}
      />
    ) : null;
  }

  return (
    <Animated.View style={[styles.screen, dragged]}>
      {/* The swipe down lives on the top bar only, so the chips below still scroll sideways. */}
      <GestureDetector gesture={swipe}>
        <View>
          <TopBar title="Network map">
            {filtering && !noMatch ? <ToolButton icon="search" label="Fit to results" onPress={fitResults} /> : null}
            <ToolButton icon="expand" label="Fit" a11yLabel="Fit the whole map" onPress={() => map.current?.fit()} />
          </TopBar>
        </View>
      </GestureDetector>
      <View>
          <View style={[styles.controls, wide && styles.controlsWide, { paddingLeft: insets.left + space.s3, paddingRight: insets.right + space.s3 }]}>
            <View style={wide ? styles.half : undefined}>
              <SearchField
                value={query}
                onChangeText={(q) => {
                  map.current?.nudge();
                  setQuery(q);
                }}
                label="Search the map"
                placeholder="Name, maker, IP or owner"
              />
            </View>
            <View style={wide ? styles.half : undefined}>
              <Chips
                label="Filter the map"
                variant="filter"
                options={MAP_FILTERS}
                value={filter}
                onChange={(f) => {
                  map.current?.nudge();
                  setFilter(f);
                }}
              />
            </View>
          </View>
          {layout.clusters.length > 1 ? (
            <View style={[styles.people, { paddingLeft: insets.left + space.s3, paddingRight: insets.right + space.s3 }]}>
              <Chips
                label="Focus on a person"
                variant="outline"
                options={people}
                value={person ?? ALL}
                onChange={(key) => focusPerson(key === ALL || key === person ? null : key)}
              />
            </View>
          ) : null}
          {focused ? (
            <View style={[styles.focus, { paddingLeft: insets.left + space.s4, paddingRight: insets.right + space.s3 }]} accessibilityLiveRegion="polite">
              <Text role="footnote" shrink>
                {focusWords}
              </Text>
              <Pressable
                onPress={() => focusPerson(null)}
                hitSlop={(touch.min - 28) / 2}
                accessibilityRole="button"
                accessibilityLabel="Clear the focus and show everyone"
                style={({ pressed }) => [styles.clearFocus, pressed && styles.pressed]}>
                <Icon name="xmark" size={12} color={colors.text2} weight={2.75} />
              </Pressable>
            </View>
          ) : null}
          {stale ? (
            <View style={[styles.note, { paddingLeft: insets.left + space.s4, paddingRight: insets.right + space.s4 }]}>
              <StaleNote />
            </View>
          ) : null}
      </View>
      <View style={styles.area} onLayout={onLayout}>
        {body}
        {noMatch ? (
          <View style={styles.noMatch} pointerEvents="box-none">
            <View style={styles.noMatchCard} accessibilityLiveRegion="polite">
              <Text role="headline" align="center">
                No devices match
              </Text>
              <Button label="Clear" variant="plain" onPress={clearFilters} accessibilityHint="Clears the search and the filter" />
            </View>
          </View>
        ) : null}
        <View style={[styles.peek, { paddingLeft: insets.left + space.s3, paddingRight: insets.right + space.s3 }]} pointerEvents="box-none">
          {peek ? (
            <PeekCard
              key={peek.id}
              device={peek}
              now={now}
              stale={stale}
              canManage={canManage}
              pinging={pingingId === peek.id}
              pingError={ping.deviceId === peek.id && !ping.running ? ping.error : null}
              onPing={() => ping.run(peek.id)}
              onOpen={() => setSheetId(peek.id)}
              onClose={closePeek}
              bottomInset={bottomInset}
            />
          ) : null}
        </View>
      </View>
      <DeviceSheet
        deviceId={sheetId}
        siteId={site.id}
        members={memberList}
        canManage={canManage}
        stale={stale}
        onClose={() => setSheetId(null)}
      />
    </Animated.View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  // Opaque on every platform (DESIGN.md: Android bars are never see-through).
  top: {
    paddingBottom: space.s2,
    backgroundColor: colors.secondaryGroupedBackground,
    borderBottomWidth: 1,
    borderBottomColor: colors.separator,
    gap: space.s2,
  },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.s3, minHeight: touch.min },
  close: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.raised,
  },
  pressed: { opacity: 0.7 },
  tools: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space.s2 },
  note: { paddingVertical: space.s2, backgroundColor: colors.secondaryGroupedBackground },
  controls: { paddingBottom: space.s2, gap: space.s2, backgroundColor: colors.secondaryGroupedBackground },
  controlsWide: { flexDirection: 'row', alignItems: 'center', gap: space.s3 },
  half: { flex: 1, minWidth: 0 },
  people: { paddingBottom: space.s2, backgroundColor: colors.secondaryGroupedBackground },
  focus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s2,
    paddingVertical: space.s2,
    backgroundColor: colors.secondaryGroupedBackground,
    borderTopWidth: 1,
    borderTopColor: colors.separator,
  },
  clearFocus: {
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.raised,
  },
  noMatch: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: space.gutter },
  noMatchCard: {
    padding: space.card,
    gap: space.s2,
    borderRadius: radius.card,
    backgroundColor: colors.secondaryGroupedBackground,
  },
  area: { flex: 1, overflow: 'hidden' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.gutter, gap: space.s3 },
  peek: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
}));
