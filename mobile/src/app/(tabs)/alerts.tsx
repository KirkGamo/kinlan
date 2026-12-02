import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, useWindowDimensions, View } from 'react-native';

import { useAcknowledgeMany, useAlerts, type Alert, type AlertCounts, type AlertKind } from '@/api/alerts';
import type { Site } from '@/api/circles';
import { pushSupported, useNotificationSwitches, useUpdateNotificationSwitches } from '@/api/push';
import { selectSite, useTabData } from '@/api/selection';
import { Card, Chips, ErrorCard, Loader, Screen, SegmentedControl, Text } from '@/components/ui';
import { AlertMenu } from '@/features/alerts/alert-menu';
import { AlertRow, AlertsEmpty, SelectBar, UndoBar } from '@/features/alerts/alert-row';
import { byDay, byDayGrouped, deviceOf, ending, KIND_WORD, KINDS, mutedUntil, repeatWords, rowTime, type AlertGroup } from '@/features/alerts/model';
import { SwipeToAck } from '@/features/alerts/swipe-to-ack';
import { useUndoableAck } from '@/features/alerts/use-undoable-ack';
import { ago } from '@/features/overview/model';
import { SiteHeader } from '@/features/overview/site-header';
import { FirstRowProvider } from '@/features/settings/inset-list';
import { useNow } from '@/hooks/use-now';
import { haptics } from '@/haptics';
import { makeStyles, radius, size, space, touch, useTheme } from '@/theme';

/**
 * Alerts (briefs.md section 5): what needs attention, newest first, Open then Resolved, by day.
 * The list is virtualized (LargeTitleScreen's list mode) and loads older alerts as the end comes
 * near. Chips filter by kind on the server, with open counts. Repeats of one alert on one day
 * collapse into a row that expands. Owners and admins acknowledge with a swipe, the row's button,
 * TalkBack, a day's "Acknowledge all" or Select; every batch has one Undo for 5 seconds. Device
 * alerts are reviewed instead (trusting the device resolves them). Each alert's menu mutes its
 * kind's pushes for this member.
 */
export default function AlertsScreen() {
  const styles = useStyles();
  const tab = useTabData();
  if (tab.state === 'loading') {
    return (
      <Screen title="Alerts">
        <Card style={styles.center}>
          <Loader label="Loading" slowHint />
        </Card>
      </Screen>
    );
  }
  if (tab.state === 'error') {
    return (
      <Screen title="Alerts">
        <ErrorCard message={tab.message} onRetry={tab.retry} />
      </Screen>
    );
  }
  const { sites, site, canManage } = tab;
  if (!site) {
    return (
      <Screen title="Alerts">
        <AlertsEmpty>
          No alerts. Add a site and pair its agent, and KinLAN will tell you when something needs attention.
        </AlertsEmpty>
      </Screen>
    );
  }
  return <Feed key={site.id} site={site} sites={sites} canManage={canManage} />;
}

/** One line of the virtualized list: a day's header, or one row of that day's inset group. */
type Item =
  | { t: 'day'; key: string; heading: string; ackIds: string[] }
  | { t: 'group'; key: string; heading: string; group: AlertGroup; first: boolean; last: boolean }
  | { t: 'repeat'; key: string; heading: string; alert: Alert; last: boolean }
  | { t: 'resolved'; key: string; heading: string; alert: Alert; first: boolean; last: boolean };

type Filter = AlertKind | 'all';

/** Device alerts are reviewed, not acknowledged: trusting the device resolves them. */
const isDeviceAlert = (a: Alert) => a.kind === 'devices';
const plural = (n: number) => `${n} ${n === 1 ? 'alert' : 'alerts'}`;

function Feed({ site, sites, canManage }: { site: Site; sites: Site[]; canManage: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const [tab, setTab] = useState<'open' | 'resolved'>('open');
  const [kind, setKind] = useState<Filter>('all');
  const open = useAlerts(site.id, 'open', kind);
  const resolved = useAlerts(site.id, 'resolved', kind);
  const ack = useAcknowledgeMany(site.id);
  const undoable = useUndoableAck(ack);
  const now = useNow(30_000);
  const [refreshing, setRefreshing] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [menuFor, setMenuFor] = useState<Alert | null>(null);

  const allOpen = open.data?.pages.flatMap((p) => p.items) ?? [];
  const openItems = allOpen.filter((a) => !undoable.hidden.includes(a.id));
  const resolvedItems = resolved.data?.pages.flatMap((p) => p.items) ?? [];
  const counts: AlertCounts | undefined = open.data?.pages[0]?.counts;
  const ackable = (a: Alert) => canManage && !isDeviceAlert(a);
  const anyAckable = openItems.some(ackable);
  const inSelect = selecting && tab === 'open' && canManage;
  const openTotal = counts ? counts[kind] : openItems.length;
  const sub = open.data ? (openTotal ? `${openTotal} open` : 'Nothing open') : 'Loading…';

  async function refresh() {
    haptics.tick(); // released past the pull threshold
    setRefreshing(true);
    await Promise.all([open.refetch(), resolved.refetch()]);
    setRefreshing(false);
  }

  const go = (a: Alert) => {
    const device = deviceOf(a);
    if (device) router.navigate({ pathname: '/devices', params: { device } });
    else if (canManage && a.type !== 'back_online') router.push({ pathname: '/diagnose', params: { site: a.site_id } });
    else router.navigate('/');
  };
  const agoOf = (iso: string) => ago(iso, now);

  const acknowledge = (ids: string[], title: string) => {
    setSelected((s) => s.filter((id) => !ids.includes(id)));
    undoable.acknowledge(ids, title);
  };
  const toggle = (ids: string[]) => {
    haptics.tick();
    setSelected((s) => (ids.every((id) => s.includes(id)) ? s.filter((id) => !ids.includes(id)) : [...s, ...ids.filter((id) => !s.includes(id))]));
  };
  const expand = (key: string) => {
    haptics.tick();
    setExpanded((e) => (e.includes(key) ? e.filter((k) => k !== key) : [...e, key]));
  };
  const stopSelecting = () => {
    setSelecting(false);
    setSelected([]);
  };

  // ---- the rows
  const items: Item[] = [];
  if (tab === 'open') {
    for (const { heading, groups } of byDayGrouped(openItems, now)) {
      const ackIds = groups.flatMap((g) => g.alerts.filter(ackable).map((a) => a.id));
      items.push({ t: 'day', key: `d-${heading}`, heading, ackIds });
      groups.forEach((group, i) => {
        const last = i === groups.length - 1;
        const open_ = group.alerts.length > 1 && expanded.includes(group.key);
        items.push({ t: 'group', key: group.key, heading, group, first: i === 0, last: last && !open_ });
        if (open_) {
          group.alerts.forEach((alert, j) =>
            items.push({ t: 'repeat', key: `${group.key}|${alert.id}`, heading, alert, last: last && j === group.alerts.length - 1 }),
          );
        }
      });
    }
  } else {
    for (const { heading, items: day } of byDay(resolvedItems, now)) {
      items.push({ t: 'day', key: `r-${heading}`, heading, ackIds: [] });
      day.forEach((alert, i) => items.push({ t: 'resolved', key: alert.id, heading, alert, first: i === 0, last: i === day.length - 1 }));
    }
  }

  const corners = (first: boolean, last: boolean) => [styles.cell, first && styles.cellFirst, last && styles.cellLast];

  const renderItem = (item: Item) => {
    if (item.t === 'day') {
      const all = inSelect && item.ackIds.length > 0;
      const when = item.heading === 'Today' || item.heading === 'Yesterday' ? item.heading.toLowerCase() : item.heading;
      return (
        <View style={styles.dayHeader}>
          <Text role="footnote" color="text2" accessibilityRole="header">
            {item.heading}
          </Text>
          {all ? (
            <Pressable
              onPress={() => acknowledge(item.ackIds, `${plural(item.ackIds.length)} from ${when}`)}
              accessibilityRole="button"
              accessibilityLabel={`Acknowledge all ${plural(item.ackIds.length)} from ${when}`}
              hitSlop={{ top: 10, bottom: 10 }}
              style={({ pressed }) => [styles.dayAction, pressed && styles.pressed]}>
              <Text role="footnote" color="tint" strong>
                Acknowledge all
              </Text>
            </Pressable>
          ) : null}
        </View>
      );
    }
    if (item.t === 'resolved') {
      const a = item.alert;
      return (
        <View style={corners(item.first, item.last)}>
          <FirstRowProvider value={item.first}>
            <AlertRow a={a} time={rowTime(a, item.heading, agoOf)} ended={ending(a)} onOpen={() => go(a)} />
          </FirstRowProvider>
        </View>
      );
    }
    if (item.t === 'repeat') {
      const a = item.alert;
      return (
        <View style={corners(false, item.last)}>
          <FirstRowProvider value={false}>
            <AlertRow a={a} time={rowTime(a, item.heading, agoOf)} unread nested onOpen={() => go(a)} />
          </FirstRowProvider>
        </View>
      );
    }
    // A group: one alert, or repeats collapsed under the newest.
    const { group } = item;
    const a = group.alerts[0];
    const ids = group.alerts.map((x) => x.id);
    const n = ids.length;
    const can = ackable(a);
    const title = n > 1 ? `${plural(n)}: ${a.title}` : a.title;
    const ackGroup = () => acknowledge(ids, title);
    const menu = pushSupported && a.kind ? () => setMenuFor(a) : undefined;
    const row = (
      <AlertRow
        a={a}
        time={rowTime(a, item.heading, agoOf)}
        unread
        repeat={n > 1 ? repeatWords(n, item.heading) : undefined}
        expanded={n > 1 && expanded.includes(group.key)}
        selection={inSelect ? { selected: ids.every((id) => selected.includes(id)), disabled: !can } : undefined}
        onOpen={inSelect ? () => toggle(ids) : n > 1 ? () => expand(group.key) : () => go(a)}
        onAck={can ? ackGroup : undefined}
        onMenu={menu}
        // One action per row: a device alert is reviewed (trusting the device resolves it);
        // anything else is acknowledged (all its repeats at once).
        action={
          !canManage
            ? undefined
            : isDeviceAlert(a)
              ? { label: 'Review', hint: 'Opens the device to say whose it is or trust it', onPress: () => go(a) }
              : {
                  label: n > 1 ? `Acknowledge all ${n}` : 'Acknowledge',
                  hint: 'Marks it as seen and moves it to Resolved',
                  onPress: ackGroup,
                }
        }
      />
    );
    return (
      <View style={corners(item.first, item.last)}>
        <FirstRowProvider value={item.first}>
          {can && !inSelect ? (
            <SwipeToAck key={ids.join()} onAck={ackGroup}>
              {row}
            </SwipeToAck>
          ) : (
            row
          )}
        </FirstRowProvider>
      </View>
    );
  };

  // ---- above the rows: the Open / Resolved switch, the kind chips, the muted line, the states
  const current = tab === 'open' ? open : resolved;
  const chipLabel = (k: Filter) => {
    const word = k === 'all' ? 'All' : KIND_WORD[k];
    return tab === 'open' && counts ? `${word} (${counts[k]})` : word;
  };
  let state = null;
  if ((open.isPending || resolved.isPending) && !items.length) {
    state = (
      <Card style={styles.center}>
        <Loader label="Loading alerts" slowHint />
      </Card>
    );
  } else if (current.isError && !items.length) {
    state = <ErrorCard message={current.error?.message ?? ''} onRetry={() => void refresh()} />;
  } else if (!items.length) {
    state =
      tab === 'open' ? (
        <AlertsEmpty chip={{ tone: 'ok', label: 'All clear' }}>
          {kind === 'all' ? 'Nothing needs attention right now.' : `No open ${KIND_WORD[kind].toLowerCase()} alerts.`}
        </AlertsEmpty>
      ) : (
        <AlertsEmpty>Nothing resolved yet. Acknowledged and cleared alerts move here.</AlertsEmpty>
      );
  }

  const footer = (
    <>
      {current.isFetchingNextPage ? <Loader label="Loading older alerts" /> : null}
      {current.isError && items.length ? (
        <Text role="footnote" color="red" accessibilityRole="alert">
          {current.error?.message}
        </Text>
      ) : null}
      {ack.isError ? (
        <Text role="footnote" color="red" accessibilityRole="alert">
          {ack.error.message}
        </Text>
      ) : null}
    </>
  );

  const fabWidth = { width: Math.min(width, 560) - space.gutter * 2 };
  const offered = undoable.offer;
  const skipped = openItems.some(isDeviceAlert);
  let fab;
  if (offered) {
    fab = (
      <View style={fabWidth}>
        <UndoBar key={offered.ids.join()} title={offered.title} onUndo={undoable.undo} />
      </View>
    );
  } else if (inSelect) {
    const ids = selected.filter((id) => openItems.some((a) => a.id === id));
    fab = (
      <View style={fabWidth}>
        <SelectBar
          count={ids.length}
          skipped={skipped}
          onAck={() => {
            acknowledge(ids, plural(ids.length));
            stopSelecting();
          }}
        />
      </View>
    );
  }

  return (
    <Screen<Item>
      title="Alerts"
      header={<SiteHeader title="Alerts" site={site} sites={sites} sub={sub} onSwitch={selectSite} />}
      actions={
        canManage && tab === 'open' && (anyAckable || selecting) ? (
          <Pressable
            onPress={() => {
              haptics.tick();
              if (selecting) stopSelecting();
              else setSelecting(true);
            }}
            accessibilityRole="button"
            accessibilityLabel={selecting ? 'Done selecting' : 'Select alerts'}
            style={({ pressed }) => [styles.navButton, pressed && styles.pressed]}>
            <Text role="body" color="tint" strong={selecting}>
              {selecting ? 'Done' : 'Select'}
            </Text>
          </Pressable>
        ) : undefined
      }
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accentInk} colors={[colors.onYellow]} progressBackgroundColor={colors.yellow} />}
      fab={fab}
      list={{
        data: items,
        renderItem,
        keyExtractor: (item) => item.key,
        extraData: [selected, expanded, inSelect, undoable.hidden, now],
        onEndReached: () => {
          if (current.hasNextPage && !current.isFetchingNextPage) void current.fetchNextPage();
        },
        footer,
      }}>
      <SegmentedControl
        label="Show alerts"
        options={[
          { key: 'open', label: counts ? `Open (${counts.all})` : 'Open' },
          { key: 'resolved', label: 'Resolved' },
        ]}
        value={tab}
        onChange={(t) => {
          setTab(t);
          stopSelecting();
        }}
      />
      <Chips
        label="Filter by kind"
        variant="filter"
        options={(['all', ...KINDS] as Filter[]).map((k) => ({ key: k, label: chipLabel(k) }))}
        value={kind}
        onChange={(k) => {
          setKind(k);
          setSelected([]);
          setExpanded([]);
        }}
      />
      {pushSupported ? <MutedLine circleId={site.circle_id} /> : null}
      {state}
      <AlertMenu alert={menuFor} circleId={site.circle_id} onClose={() => setMenuFor(null)} />
    </Screen>
  );
}

/** "Speed: muted until 14:20 · Unmute", for each kind this member has muted. */
function MutedLine({ circleId }: { circleId: string }) {
  const styles = useStyles();
  const switches = useNotificationSwitches(circleId);
  const update = useUpdateNotificationSwitches(circleId);
  const muted = KINDS.filter((k) => switches.data?.muted_until[k]);
  if (!muted.length) return null;
  return (
    <View style={styles.muted}>
      {muted.map((k) => {
        const line = `${KIND_WORD[k]} notifications: ${mutedUntil(switches.data?.muted_until[k] ?? '').toLowerCase()}`;
        return (
          <View key={k} style={styles.mutedRow}>
            <Text role="footnote" color="text2" shrink>
              {line}
            </Text>
            <Pressable
              onPress={() => update.mutate({ unmute: k }, { onSuccess: () => haptics.confirm() })}
              disabled={update.isPending}
              accessibilityRole="button"
              accessibilityLabel={`Unmute ${KIND_WORD[k]} notifications`}
              hitSlop={{ top: 12, bottom: 12 }}
              style={({ pressed }) => [styles.dayAction, pressed && styles.pressed]}>
              <Text role="footnote" color="tint" strong>
                Unmute
              </Text>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  center: { minHeight: size.loading, alignItems: 'center', justifyContent: 'center' },
  // One row of a day's inset group, drawn cell by cell: corners on the first and last.
  cell: { backgroundColor: colors.secondaryGroupedBackground, overflow: 'hidden' },
  cellFirst: { borderTopLeftRadius: radius.group, borderTopRightRadius: radius.group, borderCurve: 'continuous' },
  cellLast: { borderBottomLeftRadius: radius.group, borderBottomRightRadius: radius.group, borderCurve: 'continuous' },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: space.s6,
    paddingTop: space.s4,
    paddingBottom: space.s2 - 2,
    paddingHorizontal: space.s4,
  },
  dayAction: { paddingHorizontal: space.s1 },
  pressed: { opacity: 0.6 },
  navButton: { minHeight: touch.min, minWidth: touch.min, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.s1 },
  muted: { gap: space.s1, paddingHorizontal: space.s4 },
  mutedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.s2 },
}));
