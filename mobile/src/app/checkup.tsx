import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { useCheckup, useRunSecurityCheck, type CheckupItem } from '@/api/checkup';
import { useSiteSummary, useSites } from '@/api/circles';
import { canManage as manages, useCurrentCircle } from '@/api/selection';
import { Button, Card, ErrorCard, GroupedSection, InfoButton, Loader, Row, StatusChip, Text } from '@/components/ui';
import { BlockSheet } from '@/features/checkup/block-sheet';
import { CheckupItemSheet } from '@/features/checkup/item-sheet';
import { itemMeta, split } from '@/features/checkup/model';
import { itemTitle, STATUS_CHIP } from '@/features/checkup/steps';
import { PushedPage } from '@/features/history/pushed-page';
import { ago, isStale } from '@/features/overview/model';
import { haptics } from '@/haptics';
import { useNow } from '@/hooks/use-now';
import { makeStyles, size, space } from '@/theme';

/**
 * The Security Checkup (plan 2026-12-01-actionable-security, 4.3): a checklist of fixes for this
 * site's network. The agent confirms five of them; an owner or admin ticks the four router
 * settings by hand; a device someone doesn't recognise gets its own item with a guided block.
 * Any member reads it; viewers see read-only rows.
 */
export default function CheckupScreen() {
  const styles = useStyles();
  const { site: siteId } = useLocalSearchParams<{ site: string }>();
  const { circle } = useCurrentCircle();
  const canManage = manages(circle);
  const site = useSites(circle?.id).data?.find((s) => s.id === siteId);
  const unpaired = site?.status === 'pending';
  const summary = useSiteSummary(siteId, !unpaired, 15_000);
  const checkup = useCheckup(siteId, 15_000, !unpaired);
  const now = useNow(10_000);
  const stale = summary.data ? isStale(summary.data, now) : false;
  const check = useRunSecurityCheck(siteId);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [blockId, setBlockId] = useState<string | null>(null);

  // Once per "Check again": refresh what it changed, and say how it went.
  // Keyed by the command, so every run refreshes once when it finishes, not only the first.
  const { status, refresh, commandId } = check;
  const reported = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!commandId || (status !== 'done' && status !== 'failed' && status !== 'expired')) return;
    const key = `${commandId}:${status}`;
    if (key === reported.current) return;
    reported.current = key;
    refresh();
    if (status === 'done') haptics.confirm();
    else haptics.reject();
  }, [commandId, status, refresh]);

  const openDevice = (deviceId: string) => {
    setOpenKey(null);
    setBlockId(null);
    router.navigate({ pathname: '/devices', params: { device: deviceId } });
  };
  const reviewDevices = () => {
    setOpenKey(null);
    router.navigate({ pathname: '/devices', params: { filter: 'review', at: String(Date.now()) } });
  };

  const head = (
    <View style={styles.head}>
      <Text role="largeTitle" accessibilityRole="header">
        Security Checkup
      </Text>
      {site ? (
        <Text role="footnote" color="text2" numberOfLines={1}>
          {site.name}
        </Text>
      ) : null}
    </View>
  );

  if (unpaired) {
    return (
      <PushedPage>
        {head}
        <Card style={styles.empty}>
          <StatusChip tone="neutral" label="Not paired" />
          <Text role="title1" accessibilityRole="header">
            Pair the agent to run the Checkup
          </Text>
          <Text role="callout" color="text2">
            {canManage
              ? 'The agent checks the router and every device once it runs on a PC on this network.'
              : 'An owner or admin of this Circle needs to pair a PC on this network first.'}
          </Text>
          {canManage ? (
            <Button label="Pair the agent" onPress={() => router.push({ pathname: '/onboarding/pair', params: { site: siteId } })} />
          ) : null}
        </Card>
      </PushedPage>
    );
  }
  if (checkup.isPending) {
    return (
      <PushedPage>
        {head}
        <View style={styles.loading}>
          <Loader label="Loading the Checkup" slowHint />
        </View>
      </PushedPage>
    );
  }
  if (checkup.isError && !checkup.data) {
    return (
      <PushedPage>
        {head}
        <ErrorCard message={checkup.error.message} onRetry={() => void checkup.refetch()} />
      </PushedPage>
    );
  }

  const data = checkup.data;
  const { open, done } = split(data.items);
  const item = data.items.find((i) => i.key === openKey) ?? null;
  const row = (i: CheckupItem) => {
    const chip = STATUS_CHIP[i.status];
    // Needs attention says what's wrong; Done says when it was checked or who ticked it.
    const subtitle = i.status === 'done' || i.group === 'manual' ? itemMeta(i, now) : i.summary;
    return (
      <Row
        key={i.key}
        title={itemTitle(i)}
        subtitle={subtitle}
        end={<StatusChip tone={chip.tone} label={chip.label} />}
        onPress={() => (i.group === 'device' && i.device_id ? setBlockId(i.device_id) : setOpenKey(i.key))}
        accessibilityLabel={`${itemTitle(i)}. ${chip.label}. ${subtitle}`}
        accessibilityHint={i.group === 'device' ? 'Opens the steps to block it on your router' : 'Opens what it means and how to fix it'}
      />
    );
  };

  return (
    <PushedPage>
      {head}
      <View style={styles.progress} accessibilityLiveRegion="polite">
        <View style={styles.progressLine}>
          <Text role="headline" tabular>{`${data.done} of ${data.total} done`}</Text>
          <InfoButton
            topic="the Security Checkup"
            title="Security Checkup"
            icon="shield"
            sentence="A list of fixes that make this network safer."
            bullets={[
              'The agent confirms some items by itself; Check again runs it now and can take a minute.',
              'Owners and admins tick the router settings by hand.',
              'Only what the agent confirms counts in the health grade; items you tick show your progress here.',
              'Viewers can read each step, and report a device they don’t recognise in Devices.',
            ]}
            technical="Check again looks for risky services, UPnP, the router’s settings page and DNS, without changing anything."
          />
        </View>
        <Text role="footnote" color={stale ? 'orange' : 'text2'} tabular>
          {stale
            ? 'The agent PC is offline, so the checks can’t run right now.'
            : data.last_checked_at
              ? `Last checked ${ago(data.last_checked_at, now)}`
              : 'Not checked yet'}
        </Text>
        {checkup.isRefetchError ? (
          <Text role="footnote" color="orange">
            {`Couldn’t refresh: ${(checkup.error?.message ?? 'no connection').replace(/\.$/, '')}. Showing the last Checkup.`}
          </Text>
        ) : null}
      </View>

      {canManage ? (
        <View style={styles.check}>
          <Button
            label={check.running ? 'Checking…' : 'Check again'}
            onPress={check.run}
            loading={check.running}
            disabled={stale}
            accessibilityHint="The agent checks for risky services, UPnP, the router’s settings page and DNS, without changing anything"
          />
          {stale ? (
            <Text role="footnote" color="text2">
              The agent PC is offline
            </Text>
          ) : null}
          {check.error && !check.running ? (
            <Text role="footnote" color="red" accessibilityRole="alert">
              {check.error}
            </Text>
          ) : null}
        </View>
      ) : (
        <Text
          role="footnote"
          color="text2"
          numberOfLines={1}
          accessibilityLabel="Only an owner or admin can change these. You can still read each step, and report a device you don’t recognise in Devices.">
          Only owners and admins can change these
        </Text>
      )}

      {open.length ? <GroupedSection header="Needs attention">{open.map(row)}</GroupedSection> : null}
      {done.length ? <GroupedSection header="Done">{done.map(row)}</GroupedSection> : null}
      {!data.items.length ? (
        <Card style={styles.empty}>
          <Text role="callout" color="text2">
            Nothing to check yet. Items appear once the agent has scanned this network.
          </Text>
        </Card>
      ) : null}

      <CheckupItemSheet
        item={item}
        siteId={siteId}
        routerVendor={data.router_vendor}
        canManage={canManage}
        onClose={() => setOpenKey(null)}
        onOpenDevice={openDevice}
        onReviewDevices={reviewDevices}
      />
      <BlockSheet deviceId={blockId} siteId={siteId} canManage={canManage} onClose={() => setBlockId(null)} onOpenDevice={openDevice} />
    </PushedPage>
  );
}

const useStyles = makeStyles(() => ({
  head: { gap: space.s1, paddingTop: space.s2 },
  progress: { gap: space.s1 },
  progressLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.s2 },
  check: { gap: space.s2 },
  loading: { minHeight: size.loading * 2, alignItems: 'center', justifyContent: 'center' },
  empty: { gap: space.s3, paddingVertical: space.s5 },
}));
