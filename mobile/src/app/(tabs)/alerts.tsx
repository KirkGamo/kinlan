import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition, SlideOutRight, useReducedMotion } from 'react-native-reanimated';

import { useAcknowledge, useAlerts, type Alert } from '@/api/alerts';
import type { Site } from '@/api/circles';
import { selectSite, useTabData } from '@/api/selection';
import { Button, Card, ErrorCard, Loader, Screen, SegmentedControl, Text } from '@/components/ui';
import { AlertRow, AlertsEmpty, UndoBar } from '@/features/alerts/alert-row';
import { byDay, deviceOf, ending, rowTime } from '@/features/alerts/model';
import { SwipeToAck } from '@/features/alerts/swipe-to-ack';
import { useUndoableAck } from '@/features/alerts/use-undoable-ack';
import { ago } from '@/features/overview/model';
import { SiteHeader } from '@/features/overview/site-header';
import { InsetGroup } from '@/features/settings/inset-list';
import { useNow } from '@/hooks/use-now';
import { haptics } from '@/haptics';
import { makeStyles, motion, size, space, useTheme } from '@/theme';

/**
 * Alerts (briefs.md section 5): what needs attention, newest first, Open then Resolved, in inset
 * groups by day. Owners and admins acknowledge (a swipe, the row's button or TalkBack), with Undo
 * for 5 seconds; a new device or open port has Review. The server already suppresses repeats
 * within 30 minutes, so the list shows exactly what it sends.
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

function Feed({ site, sites, canManage }: { site: Site; sites: Site[]; canManage: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const open = useAlerts(site.id, 'open');
  const resolved = useAlerts(site.id, 'resolved');
  const ack = useAcknowledge(site.id);
  const undoable = useUndoableAck(ack);
  const now = useNow(30_000);
  const reduce = useReducedMotion();
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<'open' | 'resolved'>('open');

  const allOpen = open.data?.pages.flatMap((p) => p.items) ?? [];
  const openItems = allOpen.filter((a) => !undoable.hidden.includes(a.id));
  const resolvedItems = resolved.data?.pages.flatMap((p) => p.items) ?? [];
  const offered = allOpen.find((a) => a.id === undoable.offer);
  const sub = open.data ? (openItems.length ? `${openItems.length}${open.hasNextPage ? '+' : ''} open` : 'Nothing open') : 'Loading…';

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

  let body;
  if (open.isPending || resolved.isPending) {
    body = (
      <Card style={styles.center}>
        <Loader label="Loading alerts" slowHint />
      </Card>
    );
  } else if (open.isError || resolved.isError) {
    body = <ErrorCard message={(open.error ?? resolved.error)?.message ?? ''} onRetry={() => void refresh()} />;
  } else if (!openItems.length && !resolvedItems.length) {
    body = (
      <AlertsEmpty chip={{ tone: 'ok', label: 'All clear' }}>No alerts. KinLAN will tell you when something needs attention.</AlertsEmpty>
    );
  } else if (tab === 'open') {
    body = (
      <>
        {openItems.length ? (
          byDay(openItems, now).map((g) => (
            <InsetGroup key={g.heading} header={g.heading}>
              {g.items.map((a) => {
                const device = deviceOf(a);
                const ackable = canManage && !device;
                const row = (
                  <AlertRow
                    a={a}
                    time={rowTime(a, g.heading, agoOf)}
                    unread
                    onOpen={() => go(a)}
                    onAck={ackable ? () => undoable.acknowledge(a.id) : undefined}
                    // One action per row (prototype): a device alert is reviewed (trusting the
                    // device resolves it); anything else is acknowledged.
                    action={
                      !canManage
                        ? undefined
                        : device
                          ? { label: 'Review', hint: 'Opens the device to say whose it is or trust it', onPress: () => go(a) }
                          : { label: 'Acknowledge', hint: 'Marks it as seen and moves it to Resolved', onPress: () => undoable.acknowledge(a.id) }
                    }
                  />
                );
                return (
                  <Animated.View
                    key={a.id}
                    exiting={reduce ? FadeOut.duration(motion.reducedFade) : SlideOutRight.duration(motion.screen)}
                    layout={reduce ? undefined : LinearTransition.duration(motion.small)}>
                    {ackable ? <SwipeToAck onAck={() => undoable.acknowledge(a.id)}>{row}</SwipeToAck> : row}
                  </Animated.View>
                );
              })}
            </InsetGroup>
          ))
        ) : (
          <AlertsEmpty chip={{ tone: 'ok', label: 'All clear' }}>Nothing needs attention right now.</AlertsEmpty>
        )}
        {open.hasNextPage ? <Button label="Show older open alerts" variant="plain" loading={open.isFetchingNextPage} onPress={() => void open.fetchNextPage()} /> : null}
        {ack.isError ? (
          <Text role="footnote" color="red" accessibilityRole="alert">
            {ack.error.message}
          </Text>
        ) : null}
      </>
    );
  } else {
    body = resolvedItems.length ? (
      <>
        {byDay(resolvedItems, now).map((g) => (
          <InsetGroup key={g.heading} header={g.heading}>
            {g.items.map((a) => (
              <Animated.View key={a.id} entering={reduce ? undefined : FadeIn.duration(motion.small)}>
                <AlertRow a={a} time={rowTime(a, g.heading, agoOf)} ended={ending(a)} onOpen={() => go(a)} />
              </Animated.View>
            ))}
          </InsetGroup>
        ))}
        {resolved.hasNextPage ? (
          <Button label="Show older" variant="plain" loading={resolved.isFetchingNextPage} onPress={() => void resolved.fetchNextPage()} />
        ) : null}
      </>
    ) : (
      <AlertsEmpty>Nothing resolved yet. Acknowledged and cleared alerts move here.</AlertsEmpty>
    );
  }

  return (
    <Screen
      title="Alerts"
      header={<SiteHeader title="Alerts" site={site} sites={sites} sub={sub} onSwitch={selectSite} />}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.tint} colors={[colors.onYellow]} progressBackgroundColor={colors.yellow} />}
      fab={
        offered ? (
          <View style={{ width: Math.min(width, 560) - space.gutter * 2 }}>
            <UndoBar key={offered.id} title={offered.title} onUndo={undoable.undo} />
          </View>
        ) : undefined
      }>
      {open.data && resolved.data && (allOpen.length || resolvedItems.length) ? (
        <SegmentedControl
          label="Show alerts"
          options={[
            { key: 'open', label: `Open (${openItems.length}${open.hasNextPage ? '+' : ''})` },
            { key: 'resolved', label: 'Resolved' },
          ]}
          value={tab}
          onChange={setTab}
        />
      ) : null}
      {body}
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  center: { minHeight: size.loading, alignItems: 'center', justifyContent: 'center' },
}));
