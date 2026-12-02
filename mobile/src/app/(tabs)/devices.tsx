import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState, type ReactElement } from 'react';
import { RefreshControl, View } from 'react-native';

import { useSiteSummary, type Circle, type Site } from '@/api/circles';
import { useDevices, useMembers, type Device, type Member } from '@/api/overview';
import { selectSite, useTabData } from '@/api/selection';
import { useOlderCount, useOlderDevices, useReviewDevices } from '@/api/devices';
import { Button, Card, Chips, ErrorCard, InfoButton, Loader, Screen, SearchField, SegmentedControl, Text } from '@/components/ui';
import { DeviceMap } from '@/features/devices/device-map';
import { DeviceActions } from '@/features/devices/device-actions';
import {
  DeviceRow,
  EmptyState,
  GroupCell,
  PersonHeader,
  ReviewBar,
  ReviewHeader,
  SectionHeader,
  StaleNote,
} from '@/features/devices/device-list';
import { DeviceSheet } from '@/features/devices/device-sheet';
import { fromCard } from '@/features/devices/map/filters';
import { handOffMap } from '@/features/devices/map/handoff';
import { PortCheck } from '@/features/devices/port-check';
import { FILTERS, matches, searchMatches, type Filter } from '@/features/devices/model';
import { isStale } from '@/features/overview/model';
import { useMe } from '@/api/session';
import { SiteHeader } from '@/features/overview/site-header';
import { useNow } from '@/hooks/use-now';
import { haptics } from '@/haptics';
import { makeStyles, size, space, useTheme } from '@/theme';

type View_ = 'people' | 'status' | 'map';

/** The older devices' caption, in full for screen readers. */
const OLDER_FULL = 'Not seen for 30 days, or 7 for a private address. Owners and admins can forget one in its sheet.';
const VIEWS: { key: View_; label: string }[] = [
  { key: 'people', label: 'People' },
  { key: 'status', label: 'Status' },
  { key: 'map', label: 'Map' },
];

/** One line of the virtualized list: a section's header, a device row, or a section's note. */
type Item =
  | { t: 'header'; key: string; group: Group }
  | { t: 'row'; key: string; group: Group; d: Device; first: boolean; last: boolean }
  | { t: 'none'; key: string }
  | { t: 'older'; key: string; d: Device; first: boolean; last: boolean };

/**
 * Devices (briefs.md section 2): "Who's on my network?" People, Status and Map views over the
 * same devices, filter chips, and the device sheet. Every action on the map is also in the lists.
 * People and Status are virtualized (LargeTitleScreen's list mode), so the swipeable rows sit in
 * the gesture library's list and a fling scrolls on Android. Older devices (not seen for 30 days,
 * 7 for a private address) stay out of the lists and the map until "Show N older devices".
 */
export default function DevicesScreen() {
  const styles = useStyles();
  const tab = useTabData();
  if (tab.state === 'loading') {
    return (
      <Screen title="Devices">
        <Card style={styles.center}>
          <Loader label="Loading" />
        </Card>
      </Screen>
    );
  }
  if (tab.state === 'error') {
    return (
      <Screen title="Devices">
        <ErrorCard message={tab.message} onRetry={tab.retry} />
      </Screen>
    );
  }
  const { circle, sites, site, canManage } = tab;
  if (!site) {
    return (
      <Screen title="Devices">
        <EmptyState icon="house" body="No sites yet. Add a site on Overview, then pair a PC on it to see its devices." />
      </Screen>
    );
  }
  if (site.status === 'pending') {
    return (
      <Screen title="Devices" header={<SiteHeader title="Devices" site={site} sites={sites} sub="Not paired yet" onSwitch={selectSite} />}>
        <EmptyState
          icon="devices"
          title="No devices yet"
          body={
            canManage
              ? 'Devices appear after the agent’s first scan. Pair a PC on this network first.'
              : 'Devices appear once an owner or admin pairs a PC on this network.'
          }>
          {canManage ? (
            <Button label="Pair the agent" onPress={() => router.push({ pathname: '/onboarding/pair', params: { site: site.id } })} />
          ) : null}
        </EmptyState>
      </Screen>
    );
  }
  return <Live key={site.id} circle={circle} site={site} sites={sites} canManage={canManage} />;
}

function Live({ circle, site, sites, canManage }: { circle: Circle; site: Site; sites: Site[]; canManage: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const devices = useDevices(site.id);
  const members = useMembers(circle.id);
  const summary = useSiteSummary(site.id, true, 15_000);
  const now = useNow(10_000);
  const meId = useMe().data?.id;
  const [view, setView] = useState<View_>('people');
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [pingOnOpen, setPingOnOpen] = useState(false);
  // Long-press (or a row's TalkBack action) opens quick actions; `rename` jumps to the form.
  const [actions, setActions] = useState<{ device: Device; rename: boolean } | null>(null);
  const open = (id: string, ping = false) => {
    setActions(null);
    setPingOnOpen(ping);
    setSelected(id);
  };
  // Links into Devices: ?device=… opens that device's sheet (an alert's Review, a push), and
  // ?filter=…&at=… sets the filter (Overview's "new devices to review"). `at` makes a repeat
  // tap of the same link apply again.
  const { device: asked, filter: askedFilter, at } = useLocalSearchParams<{ device?: string; filter?: Filter; at?: string }>();
  const [handled, setHandled] = useState<string | undefined>(undefined);
  if (asked && asked !== handled) {
    setHandled(asked);
    setSelected(asked);
  } else if (!asked && handled) {
    setHandled(undefined); // the link was cleared, so the same device can be linked again
  }
  const filterRequest = askedFilter && FILTERS.some((f) => f.key === askedFilter) ? `${askedFilter}-${at ?? ''}` : undefined;
  const [handledFilter, setHandledFilter] = useState<string | undefined>(undefined);
  if (filterRequest && filterRequest !== handledFilter) {
    setHandledFilter(filterRequest);
    setFilter(askedFilter as Filter);
    setQuery(''); // a link shows everything it points at
  } else if (!filterRequest && handledFilter) {
    setHandledFilter(undefined);
  }
  // Once applied, clear the link: switching site remounts this screen (key={site.id}), and a
  // param left behind would open the old site's device sheet under the new site.
  useEffect(() => {
    if (asked) router.setParams({ device: undefined });
  }, [asked]);
  useEffect(() => {
    if (askedFilter || at) router.setParams({ filter: undefined, at: undefined });
  }, [askedFilter, at]);
  const [refreshing, setRefreshing] = useState(false);
  const olderCount = useOlderCount(site.id);
  const [showOlder, setShowOlder] = useState(false);
  const older = useOlderDevices(site.id, showOlder);
  // Selecting new devices to review together (null: not selecting).
  const [picking, setPicking] = useState<Set<string> | null>(null);
  const review = useReviewDevices(site.id);
  const toggle = (id: string) =>
    setPicking((p) => {
      if (!p) return p;
      const next = new Set(p);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      haptics.tick();
      return next;
    });
  const act = (body: { trusted: boolean; owner_user_id?: null }) => {
    if (!picking?.size) return;
    review.mutate(
      { device_ids: [...picking], ...body },
      {
        onSuccess: () => {
          haptics.confirm();
          setPicking(null);
        },
        onError: haptics.reject,
      },
    );
  };

  const stale = summary.data ? isStale(summary.data, now) : false;
  const list = devices.data ?? [];
  const online = list.filter((d) => d.online).length;
  const fresh = list.filter((d) => d.needs_review).length;
  const sub = devices.data
    ? `${list.length} ${list.length === 1 ? 'device' : 'devices'}${stale ? '' : ` · ${online} online`}${fresh ? ` · ${fresh} new` : ''}`
    : 'Loading…';

  async function refresh() {
    haptics.tick(); // released past the pull threshold
    setRefreshing(true);
    await Promise.all([devices.refetch(), members.refetch(), summary.refetch(), ...(showOlder ? [older.refetch()] : [])]);
    setRefreshing(false);
  }

  const searching = query.trim().length > 0;
  const shows = (d: Device) => matches(d, filter) && searchMatches(d, query);

  let body: ReactElement | null = null;
  const items: Item[] = [];
  const swipe = canManage && !picking ? { siteId: site.id, members: members.data ?? [] } : undefined;
  const ready = !devices.isPending && !members.isPending && !devices.isError && !members.isError;
  if (devices.isPending || members.isPending) {
    body = (
      <Card style={styles.center}>
        <Loader label="Loading devices" />
      </Card>
    );
  } else if (devices.isError || members.isError) {
    body = <ErrorCard message={(devices.error ?? members.error)?.message ?? ''} onRetry={() => void refresh()} />;
  } else if (list.length === 0 && !olderCount) {
    body = (
      <EmptyState
        icon="devices"
        title="No devices found yet"
        body="The agent scans the network every few minutes. Devices show up here after its first scan."
      />
    );
  } else if (view === 'map') {
    body = (
      <DeviceMap
        devices={list}
        members={members.data ?? []}
        meId={meId}
        filter={filter}
        query={query}
        summary={summary.data}
        gatewayIp={site.gateway_ip}
        selectedId={selected}
        onSelect={setSelected}
        onExpand={({ view, person, problemsOnly }) => {
          handOffMap({ siteId: site.id, view, person, query, filter: fromCard(filter, problemsOnly) });
          router.push({ pathname: '/map', params: { site: site.id } });
        }}
        stale={stale}
      />
    );
  } else {
    const groups = view === 'people' ? byPerson(list, members.data ?? []) : byStatus(list);
    const shown = groups
      .map((g) => ({ ...g, items: g.items.filter(shows) }))
      .filter((g) => g.items.length > 0 || (g.person && filter === 'all' && !searching));
    for (const g of shown) {
      items.push({ t: 'header', key: `h-${g.key}`, group: g });
      if (!g.items.length) items.push({ t: 'none', key: `n-${g.key}` });
      g.items.forEach((d, i) => items.push({ t: 'row', key: d.id, group: g, d, first: i === 0, last: i === g.items.length - 1 }));
    }
    const olderShown = showOlder ? (older.data ?? []).filter(shows) : [];
    olderShown.forEach((d, i) => items.push({ t: 'older', key: `o-${d.id}`, d, first: i === 0, last: i === olderShown.length - 1 }));
    if (!shown.length && !olderShown.length && (searching || filter !== 'all')) {
      body = (
        <EmptyState icon="search" body={searching ? `No devices match “${query.trim()}”.` : 'No devices match this filter.'}>
          {searching ? <Button label="Clear search" variant="plain" onPress={() => setQuery('')} /> : null}
        </EmptyState>
      );
    }
  }

  const renderItem = (item: Item) => {
    if (item.t === 'none') {
      return (
        <View style={styles.footnote}>
          <Text role="footnote" color="text2">
            No devices yet. Open one and choose them under “Whose is this?”.
          </Text>
        </View>
      );
    }
    if (item.t === 'header') {
      const g = item.group;
      if (g.person) return <PersonHeader name={g.title} items={g.items} stale={stale} me={g.key === meId} />;
      if (g.key === 'review' && canManage && g.items.length > 1) {
        return (
          <ReviewHeader
            count={g.items.length}
            picking={picking}
            onStart={() => setPicking(new Set())}
            onCancel={() => setPicking(null)}
            onAll={() => setPicking(new Set(g.items.map((d) => d.id)))}
          />
        );
      }
      return (
        <SectionHeader
          title={g.title}
          end={
            <Text role="footnote" color="text2" tabular>
              {String(g.items.length)}
            </Text>
          }
        />
      );
    }
    if (item.t === 'older') {
      const { d } = item;
      return (
        <>
          {item.first ? <SectionHeader title="Older devices" /> : null}
          <GroupCell first={item.first} last={item.last}>
            <DeviceRow d={d} stale={stale} first={item.first} withOwner onPress={() => open(d.id)} />
          </GroupCell>
        </>
      );
    }
    const { d, group: g } = item;
    return (
      <GroupCell first={item.first} last={item.last}>
        <DeviceRow
          d={d}
          stale={stale}
          first={item.first}
          withOwner={view !== 'people'}
          picked={picking && g.key === 'review' ? picking.has(d.id) : undefined}
          onPress={() => (picking && g.key === 'review' ? toggle(d.id) : open(d.id))}
          onActions={canManage && !picking ? (rename) => setActions({ device: d, rename }) : undefined}
          onPing={canManage ? () => open(d.id, true) : undefined}
          swipe={swipe}
        />
      </GroupCell>
    );
  };

  // The older devices' row closes the People and Status lists (the map leaves them out).
  const listed = ready && view !== 'map';
  const footer = (
    <>
      {listed && olderCount > 0 && !showOlder ? (
        <Button
          label={`Show ${olderCount} older ${olderCount === 1 ? 'device' : 'devices'}`}
          variant="plain"
          onPress={() => {
            haptics.tick();
            setShowOlder(true);
          }}
          accessibilityHint="Devices not seen for 30 days, or 7 for a private address"
        />
      ) : null}
      {listed && showOlder && older.isPending ? <Loader label="Loading older devices" /> : null}
      {listed && showOlder && older.isError ? <ErrorCard message={older.error.message} onRetry={() => void older.refetch()} /> : null}
      {listed && showOlder && older.data ? (
        <View style={[styles.footnote, styles.caption]}>
          <Text
            role="footnote"
            color="text2"
            numberOfLines={1}
            shrink
            accessibilityLabel={older.data.length ? OLDER_FULL : undefined}>
            {older.data.length ? 'Not seen for 30 days or more' : 'No older devices.'}
          </Text>
          {older.data.length ? (
            <InfoButton
              topic="older devices"
              title="Older devices"
              icon="devices"
              sentence="Devices not seen for 30 days, or 7 for a private address, leave the lists and the map."
              bullets={['Nothing is deleted by itself.', 'Owners and admins can forget one in its sheet.']}
            />
          ) : null}
        </View>
      ) : null}
      {canManage ? (
        <>
          <SectionHeader
            title="Risky ports"
            end={
              <InfoButton
                topic="risky ports"
                title="Risky ports"
                icon="shield"
                sentence="Checks every device for services that let others in."
                bullets={['Open file sharing', 'Remote access', 'Unencrypted logins', 'It runs by itself every night at 3:00.']}
              />
            }
          />
          <Card>
            <Text
              role="footnote"
              color="text2"
              numberOfLines={1}
              accessibilityLabel="Checks every device for open file sharing, remote access and unencrypted logins. It runs by itself every night at 3:00.">
              Checks nightly at 3:00
            </Text>
            <PortCheck siteId={site.id} disabled={stale} why={stale ? 'Port checks run from the agent, which is offline right now.' : undefined} />
          </Card>
        </>
      ) : null}
    </>
  );

  return (
    <Screen
      title="Devices"
      header={<SiteHeader title="Devices" site={site} sites={sites} sub={sub} onSwitch={selectSite} />}
      fab={picking ? <ReviewBar count={picking.size} busy={review.isPending} error={review.isError ? review.error.message : null} onTrust={() => act({ trusted: true })} onShared={() => act({ trusted: true, owner_user_id: null })} /> : null}
      onReselectAtTop={() => {
        // Tapping Devices again at the top clears the filter (and the search).
        if (filter === 'all' && !query) return;
        haptics.tick();
        setFilter('all');
        setQuery('');
      }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accentInk} colors={[colors.onYellow]} progressBackgroundColor={colors.yellow} />}
      list={{
        data: items,
        renderItem,
        keyExtractor: (item) => item.key,
        extraData: [picking, stale, canManage, view, meId],
        footer,
      }}>
      <SearchField value={query} onChangeText={setQuery} label="Search devices" placeholder="Name, maker, IP or owner" />
      {stale ? <StaleNote /> : null}
      <SegmentedControl label="Group devices by" options={VIEWS} value={view} onChange={setView} />
      <Chips label="Filter devices" variant="filter" options={FILTERS} value={filter} onChange={setFilter} />
      {body}
      <DeviceSheet
        deviceId={selected}
        siteId={site.id}
        members={members.data ?? []}
        canManage={canManage}
        stale={stale}
        startPing={pingOnOpen}
        onClose={() => {
          setSelected(null);
          setPingOnOpen(false);
        }}
      />
      <DeviceActions
        device={actions?.device ?? null}
        rename={actions?.rename ?? false}
        siteId={site.id}
        members={members.data ?? []}
        stale={stale}
        onClose={() => setActions(null)}
        onPing={(id) => open(id, true)}
        onOpen={(id) => open(id)}
      />
    </Screen>
  );
}

type Group = { key: string; title: string; items: Device[]; person?: boolean };

/** Needs review first, then one group per member, then shared and unassigned. */
function byPerson(list: Device[], members: Member[]): Group[] {
  const review = list.filter((d) => d.needs_review);
  const rest = list.filter((d) => !d.needs_review);
  return [
    { key: 'review', title: 'Needs review', items: review },
    ...members.map((m) => ({ key: m.user_id, title: m.display_name, items: rest.filter((d) => d.owner?.user_id === m.user_id), person: true })),
    { key: 'shared', title: 'Shared and unassigned', items: rest.filter((d) => !d.owner) },
  ];
}

function byStatus(list: Device[]): Group[] {
  return [
    { key: 'review', title: 'Needs review', items: list.filter((d) => d.needs_review) },
    { key: 'online', title: 'Online', items: list.filter((d) => !d.needs_review && d.online) },
    { key: 'offline', title: 'Offline', items: list.filter((d) => !d.needs_review && !d.online) },
  ];
}

const useStyles = makeStyles(() => ({
  center: { minHeight: size.loading, alignItems: 'center', justifyContent: 'center' },
  footnote: { paddingHorizontal: space.s4 },
  caption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.s2 },
}));
