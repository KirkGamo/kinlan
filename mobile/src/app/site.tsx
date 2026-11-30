import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { useSiteSummary, useSites } from '@/api/circles';
import { useLatency, useOutages, type LatencyRange, type OutageEntry } from '@/api/overview';
import { useCurrentCircle } from '@/api/selection';
import { useAlertSettings } from '@/api/settings';
import { Button, ErrorCard, GroupedSection, Loader, Row, SegmentedControl, StatusChip, Text } from '@/components/ui';
import { HeroSection, PushedPage } from '@/features/history/pushed-page';
import { LatencyChart } from '@/features/overview/latency-chart';
import { LossBars } from '@/features/overview/loss-bars';
import { ago, day, isStale, SLOW_MS } from '@/features/overview/model';
import { useNow } from '@/hooks/use-now';
import { makeStyles, size, space } from '@/theme';

const RANGES: { key: LatencyRange; label: string }[] = [
  { key: '1h', label: '1 h' },
  { key: '24h', label: '24 h' },
  { key: '7d', label: '7 d' },
  { key: '30d', label: '30 d' },
];
const RANGE_WORDS: Record<LatencyRange, string> = { '1h': '1 hour', '24h': '24 hours', '7d': '7 days', '30d': '30 days' };
const CAUSE: Record<OutageEntry['cause'], string> = {
  isp: 'Internet provider',
  lan: 'Inside the network',
  unknown: 'Cause unknown',
};
const DEFAULT_ALERT_PCT = 5;

/**
 * Site detail (plan, Section 6.2; Network Statistics): "how has the connection been, and when
 * did it break?" A segmented range, latency in a hero card, lost pings against the site's alert
 * line, and every outage as a grouped list. Opened from the Overview's connection chart; any
 * member can read it.
 */
export default function SiteDetailScreen() {
  const styles = useStyles();
  const { site: siteId } = useLocalSearchParams<{ site: string }>();
  const { circle } = useCurrentCircle();
  const site = useSites(circle?.id).data?.find((s) => s.id === siteId);
  const summary = useSiteSummary(siteId, true, 30_000);
  const [range, setRange] = useState<LatencyRange>('24h');
  const latency = useLatency(siteId, true, range);
  const settings = useAlertSettings(siteId);
  const now = useNow(30_000);
  const s = summary.data;
  const stale = s ? isStale(s, now) : false;
  const alertPct = settings.data?.loss_pct ?? DEFAULT_ALERT_PCT;
  // While a new range loads, the previous one stays on screen (placeholder data), dimmed a little.
  const switching = latency.isPlaceholderData;
  const measured = !!latency.data && ((latency.data.series.internet?.length ?? 0) + (latency.data.series.gateway?.length ?? 0)) > 0;

  return (
    <PushedPage>
      <View style={styles.head}>
        <Text role="title1" accessibilityRole="header">
          {site?.name ?? 'Connection'}
        </Text>
        <View style={styles.meta}>
          {stale ? <StatusChip tone="neutral" label="Agent offline" /> : null}
          <View style={styles.metaText}>
            <Text role="footnote" color="text2">
              {stale && s?.last_seen_at
                ? `Agent offline · last data ${ago(s.last_seen_at, now)}`
                : `Internet and router, measured every 10 seconds`}
            </Text>
          </View>
        </View>
      </View>

      <SegmentedControl label="Time range" options={RANGES} value={range} onChange={(k) => setRange(k)} />

      <HeroSection
        header={`Connection speed (latency) · ${RANGE_WORDS[range]}`}
        end={switching ? 'loading…' : measured ? 'drag to read' : undefined}
        footer={`Lower is better; under ${SLOW_MS} ms is normal.`}>
        <View style={switching ? styles.switching : undefined}>
          {latency.isError && !latency.data ? (
            <ErrorCard message={latency.error.message} onRetry={() => void latency.refetch()} />
          ) : (
            <LatencyChart data={latency.data} loading={latency.isPending} range={range} />
          )}
        </View>
      </HeroSection>

      <HeroSection header="Lost pings">
        <View style={switching ? styles.switching : undefined}>
          <LossBars data={latency.data} loading={latency.isPending} alertPct={alertPct} />
        </View>
      </HeroSection>

      <OutageLog siteId={siteId} />
    </PushedPage>
  );
}

/** Every outage, newest first, 20 at a time: why in plain words, when it started, how long. */
function OutageLog({ siteId }: { siteId: string }) {
  const styles = useStyles();
  const outages = useOutages(siteId);
  const items = outages.data?.pages.flatMap((p) => p.items) ?? [];
  const header = items.length ? `Outages · ${items.length}${outages.hasNextPage ? '+' : ''}` : 'Outages';

  if (outages.isError) {
    return (
      <HeroSection header="Outages">
        <ErrorCard message={outages.error.message} onRetry={() => void outages.refetch()} />
      </HeroSection>
    );
  }
  if (outages.isPending) {
    return (
      <GroupedSection header={header}>
        <View style={styles.center}>
          <Loader label="Loading outages" />
        </View>
      </GroupedSection>
    );
  }
  if (items.length === 0) {
    return (
      <GroupedSection
        header={header}
        footer="When the internet drops, each one appears here with when it started, how long it lasted and why.">
        <Row title="No outages recorded" end={<StatusChip tone="ok" label="None" />} />
      </GroupedSection>
    );
  }
  return (
    <>
      <GroupedSection header={header}>
        {items.map((o) => (
          <OutageRow key={o.id} o={o} />
        ))}
      </GroupedSection>
      {outages.hasNextPage ? (
        <Button label="Show older" variant="plain" loading={outages.isFetchingNextPage} onPress={() => void outages.fetchNextPage()} />
      ) : null}
    </>
  );
}

/** One outage: the cause as the title, then when it started and how long it lasted. */
function OutageRow({ o }: { o: OutageEntry }) {
  // The agent measures real outages (exact times and cause); the server can only say the agent
  // went quiet, which may be the PC switched off rather than the internet.
  const measured = o.detected_by === 'agent';
  const lasted = o.ongoing ? 'Still down' : o.duration_s != null ? `Lasted ${duration(o.duration_s)}` : '';
  const why = measured ? CAUSE[o.cause] : 'The agent stopped reporting';
  return (
    <Row
      title={why}
      subtitle={[day(o.started_at), lasted].filter(Boolean).join(' · ')}
      end={<StatusChip tone={measured ? 'down' : 'neutral'} label={o.ongoing ? 'Down now' : measured ? 'Down' : 'Agent off'} />}
      accessibilityLabel={`${measured ? 'Outage' : 'Agent off'}, ${day(o.started_at)}. ${lasted}. ${why}.`}
    />
  );
}

/** "45 s", "14 min", "2 h 5 min", "3 days 4 h" (briefs.md shared rules: plain numbers). */
function duration(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} days ${h % 24} h` : `${d} days`;
}

const useStyles = makeStyles(() => ({
  head: { gap: space.s2, paddingTop: space.s2 },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.s2 },
  metaText: { flexShrink: 1 },
  switching: { opacity: 0.6 },
  center: { minHeight: size.loading, alignItems: 'center', justifyContent: 'center' },
}));
