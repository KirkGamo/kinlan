import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, RefreshControl, useWindowDimensions, View } from 'react-native';

import { useSiteSummary, type Circle, type Site } from '@/api/circles';
import { useDevices, useMembers, type Device, type Member } from '@/api/overview';
import { selectSite, useTabData } from '@/api/selection';
import { useReviewDevices } from '@/api/devices';
import { Button, Card, Chips, ErrorCard, Icon, Loader, Screen, SectionLabel, Segmented, StatusChip, Text } from '@/components/ui';
import { DeviceMap } from '@/features/devices/device-map';
import { DeviceActions } from '@/features/devices/device-actions';
import { DeviceSheet } from '@/features/devices/device-sheet';
import { PortCheck } from '@/features/devices/port-check';
import { DeviceIcon } from '@/features/devices/icons';
import { chip, facts, FILTERS, matches, type Filter } from '@/features/devices/model';
import { isStale } from '@/features/overview/model';
import { Avatar } from '@/features/account/avatar';
import { useMe } from '@/api/session';
import { SiteHeader } from '@/features/overview/site-header';
import { useNow } from '@/hooks/use-now';
import { haptics } from '@/haptics';
import { radius, size, space, touch, makeStyles, useTheme } from '@/theme';

type View_ = 'people' | 'status' | 'map';
const VIEWS: { key: View_; label: string }[] = [
  { key: 'people', label: 'People' },
  { key: 'status', label: 'Status' },
  { key: 'map', label: 'Map' },
];

/**
 * Devices (briefs.md section 2): "Who's on my network?" People, Status and Map views over the
 * same devices, filter chips, and the device sheet. Every action on the map is also in the lists.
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
        <Card>
          <Text role="body" color="text2">
            No sites yet. Add a site on Overview, then pair a PC on it to see its devices.
          </Text>
        </Card>
      </Screen>
    );
  }
  if (site.status === 'pending') {
    return (
      <Screen title="Devices" header={<SiteHeader title="Devices" site={site} sites={sites} sub="Not paired yet" onSwitch={selectSite} />}>
        <Card>
          <Text role="title">No devices yet</Text>
          <Text role="body" color="text2">
            {canManage
              ? 'Devices appear after the agent’s first scan. Pair a PC on this network first.'
              : 'Devices appear once an owner or admin pairs a PC on this network.'}
          </Text>
          {canManage ? (
            <Button label="Pair the agent" onPress={() => router.push({ pathname: '/onboarding/pair', params: { site: site.id } })} />
          ) : null}
        </Card>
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
    await Promise.all([devices.refetch(), members.refetch(), summary.refetch()]);
    setRefreshing(false);
  }

  let body;
  if (devices.isPending || members.isPending) {
    body = (
      <Card style={styles.center}>
        <Loader label="Loading devices" />
      </Card>
    );
  } else if (devices.isError || members.isError) {
    body = <ErrorCard message={(devices.error ?? members.error)?.message ?? ''} onRetry={() => void refresh()} />;
  } else if (list.length === 0) {
    body = (
      <Card>
        <Text role="title">No devices found yet</Text>
        <Text role="body" color="text2">
          The agent scans the network every few minutes. Devices show up here after its first scan.
        </Text>
      </Card>
    );
  } else if (view === 'map') {
    body = (
      <DeviceMap
        devices={list}
        filter={filter}
        summary={summary.data}
        gatewayIp={site.gateway_ip}
        selectedId={selected}
        onSelect={setSelected}
        onMore={() => setView('status')}
        stale={stale}
      />
    );
  } else {
    const groups = view === 'people' ? byPerson(list, members.data ?? []) : byStatus(list);
    const shown = groups
      .map((g) => ({ ...g, items: g.items.filter((d) => matches(d, filter)) }))
      .filter((g) => g.items.length > 0 || (g.person && filter === 'all'));
    body = shown.length ? (
      shown.map((g) => (
        <View key={g.key} style={styles.group}>
          {g.person ? (
            <PersonHeader name={g.title} items={g.items} stale={stale} me={g.key === meId} />
          ) : g.key === 'review' && canManage && g.items.length > 1 ? (
            <ReviewHeader
              count={g.items.length}
              picking={picking}
              onStart={() => setPicking(new Set())}
              onCancel={() => setPicking(null)}
              onAll={() => setPicking(new Set(g.items.map((d) => d.id)))}
            />
          ) : (
            <SectionLabel end={String(g.items.length)}>{g.title}</SectionLabel>
          )}
          {g.items.length ? (
            g.items.map((d) => (
              <DeviceRow
                key={d.id}
                d={d}
                stale={stale}
                picked={picking && g.key === 'review' ? picking.has(d.id) : undefined}
                onPress={() => (picking && g.key === 'review' ? toggle(d.id) : open(d.id))}
                onActions={canManage && !picking ? (rename) => setActions({ device: d, rename }) : undefined}
                onPing={canManage ? () => open(d.id, true) : undefined}
              />
            ))
          ) : (
            <Text role="bodySmall" color="text2">
              No devices yet. Open one and choose them under “Whose is this?”.
            </Text>
          )}
        </View>
      ))
    ) : (
      <Card>
        <Text role="body" color="text2">
          No devices match this filter.
        </Text>
      </Card>
    );
  }

  return (
    <Screen
      title="Devices"
      header={<SiteHeader title="Devices" site={site} sites={sites} sub={sub} onSwitch={selectSite} />}
      fab={picking ? <ReviewBar count={picking.size} busy={review.isPending} error={review.isError ? review.error.message : null} onTrust={() => act({ trusted: true })} onShared={() => act({ trusted: true, owner_user_id: null })} /> : null}
      onReselectAtTop={() => {
        // Tapping Devices again at the top clears the filter.
        if (filter === 'all') return;
        haptics.tick();
        setFilter('all');
      }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.tint} colors={[colors.onYellow]} progressBackgroundColor={colors.yellow} />}>
      {stale ? (
        <Card style={styles.stale}>
          <StatusChip tone="neutral" label="Offline" />
          {/* flex: 1 lets the sentence wrap beside the chip instead of running off the card (Android). */}
          <View style={styles.staleText}>
            <Text role="bodySmall" color="text2">
              The agent isn’t reporting, so who’s online may be out of date.
            </Text>
          </View>
        </Card>
      ) : null}
      <Segmented label="Group devices by" options={VIEWS} value={view} onChange={setView} />
      <Chips label="Filter devices" variant="filter" options={FILTERS} value={filter} onChange={setFilter} />
      {body}
      {canManage ? (
        <>
          <SectionLabel>Risky ports</SectionLabel>
          <Text role="bodySmall" color="text2">
            Checks every device for open file sharing, remote access and unencrypted logins. It runs
            by itself every night at 3:00.
          </Text>
          <PortCheck siteId={site.id} disabled={stale} why={stale ? 'Port checks run from the agent, which is offline right now.' : undefined} />
        </>
      ) : null}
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

function PersonHeader({ name, items, stale, me }: { name: string; items: Device[]; stale: boolean; me: boolean }) {
  const styles = useStyles();
  const on = items.filter((d) => d.online).length;
  return (
    <View style={styles.person}>
      <Avatar name={name} me={me} size={32} />
      <Text role="title">{name}</Text>
      <Text role="bodySmall" color="text2" tabular>
        {stale || !items.length ? `${items.length} ${items.length === 1 ? 'device' : 'devices'}` : `${on} of ${items.length} online`}
      </Text>
    </View>
  );
}

function DeviceRow({
  d,
  stale,
  picked,
  onPress,
  onActions,
  onPing,
}: {
  d: Device;
  stale: boolean;
  /** Selecting: whether this row is ticked; undefined when not selecting. */
  picked?: boolean;
  onPress: () => void;
  /** Owners and admins: long-press opens quick actions (`true` opens on Rename). */
  onActions?: (rename: boolean) => void;
  onPing?: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const st = chip(d, stale);
  const canPing = !!d.ip && !stale;
  return (
    <Pressable
      onPress={onPress}
      onLongPress={
        onActions
          ? () => {
              haptics.longPress();
              onActions(false);
            }
          : undefined
      }
      accessibilityRole={picked === undefined ? 'button' : 'checkbox'}
      accessibilityState={picked === undefined ? undefined : { checked: picked }}
      accessibilityLabel={`${d.display_name}, ${st.label}${d.trusted ? ', trusted' : ''}. ${facts(d)}`}
      accessibilityHint={picked === undefined ? 'Opens the device' : undefined}
      // The same quick actions for TalkBack, where long-press isn't practical.
      accessibilityActions={
        onActions
          ? [
              { name: 'activate' },
              ...(onPing && canPing ? [{ name: 'ping', label: 'Ping test' }] : []),
              { name: 'actions', label: 'Quick actions' },
              { name: 'rename', label: 'Rename' },
            ]
          : undefined
      }
      onAccessibilityAction={(e) => {
        const name = e.nativeEvent.actionName;
        if (name === 'ping') onPing?.();
        else if (name === 'actions') onActions?.(false);
        else if (name === 'rename') onActions?.(true);
        else onPress();
      }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      {picked === undefined ? (
        <View style={styles.icon}>
          <DeviceIcon type={d.device_type} size={20} color={d.online && !stale ? colors.text : colors.text2} />
        </View>
      ) : (
        <View style={[styles.icon, picked ? styles.checkOn : styles.checkOff]}>
          {picked ? (
            <Icon name="checkmark" size={18} color={colors.onYellow} weight={2.5} />
          ) : null}
        </View>
      )}
      <View style={styles.rowText}>
        <Text role="title" numberOfLines={1}>
          {d.display_name}
        </Text>
        <Text role="bodySmall" color="text2" numberOfLines={1} tabular>
          {d.trusted ? `${facts(d)} · Trusted` : facts(d)}
        </Text>
      </View>
      <StatusChip tone={st.tone} label={st.label} />
    </Pressable>
  );
}


/** The "Needs review" label, with Select / Cancel at its end and Select all while selecting. */
function ReviewHeader({
  count,
  picking,
  onStart,
  onCancel,
  onAll,
}: {
  count: number;
  picking: Set<string> | null;
  onStart: () => void;
  onCancel: () => void;
  onAll: () => void;
}) {
  const styles = useStyles();
  return (
    <View>
      <View style={styles.reviewHead}>
        <Text role="silk" color="text2">
          {`Needs review · ${count}`}
        </Text>
        <Pressable
          onPress={picking ? onCancel : onStart}
          accessibilityRole="button"
          accessibilityLabel={picking ? 'Stop selecting' : 'Select devices to review together'}
          style={({ pressed }) => [styles.reviewLink, pressed && styles.pressed]}>
          <Text role="silk" color="yellow">
            {picking ? 'Cancel' : 'Select'}
          </Text>
        </Pressable>
      </View>
      {picking && picking.size < count ? (
        <Pressable onPress={onAll} accessibilityRole="button" style={({ pressed }) => [styles.reviewLink, pressed && styles.pressed]}>
          <Text role="labelSmall" color="yellow">{`Select all ${count}`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * Takes the floating slot while selecting: how many, then two answers for all of them. Both trust
 * them, so they leave Needs review; the second also says they're shared (in the sheet, choosing
 * an owner alone leaves a device new, which in a batch would read as nothing happening).
 */
function ReviewBar({
  count,
  busy,
  error,
  onTrust,
  onShared,
}: {
  count: number;
  busy: boolean;
  error: string | null;
  onTrust: () => void;
  onShared: () => void;
}) {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  return (
    <View style={[styles.bar, { width: width - 2 * space.gutter }]}>
      <Text role="bodySmall" color={error ? 'red' : 'text2'} accessibilityLiveRegion="polite">
        {error ?? (count ? `${count} selected` : 'Tap the devices to review together.')}
      </Text>
      <Button label="Mark as trusted" onPress={onTrust} disabled={!count} loading={busy} />
      <Button label="Trust as shared" variant="ghost" onPress={onShared} disabled={!count || busy} />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  center: { minHeight: size.loading, alignItems: 'center', justifyContent: 'center' },
  stale: { flexDirection: 'row', alignItems: 'center', gap: space.s3, paddingVertical: space.s3 },
  staleText: { flex: 1 },
  group: { gap: space.item },
  person: { flexDirection: 'row', alignItems: 'center', gap: space.s3, marginTop: space.s5, paddingHorizontal: space.s1 },
  row: {
    minHeight: size.row,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s3,
    backgroundColor: colors.card,
    borderRadius: radius.row,
    borderCurve: 'continuous',
    paddingHorizontal: space.s4,
    paddingVertical: space.s3,
  },
  pressed: { backgroundColor: colors.raised },
  icon: { width: size.well, height: size.well, borderRadius: radius.pill, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, gap: 2 },
  checkOn: { backgroundColor: colors.yellow },
  checkOff: { backgroundColor: 'transparent', borderWidth: 2, borderColor: colors.unlitRing },
  reviewHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: touch.min },
  reviewLink: { minHeight: touch.min, justifyContent: 'center', paddingHorizontal: space.s1 },
  bar: {
    gap: space.s2,
    padding: space.s3,
    backgroundColor: colors.card,
    borderRadius: radius.card,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: colors.border,
  },
}));
