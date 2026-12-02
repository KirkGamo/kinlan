import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { useSites } from '@/api/circles';
import { openReport, useCreateReport, type Report, type ReportRange } from '@/api/reports';
import { useCurrentCircle } from '@/api/selection';
import { Button, GroupedSection, Icon, Loader, Row, StatusChip, Text } from '@/components/ui';
import { PushedPage } from '@/features/history/pushed-page';
import { day } from '@/features/overview/model';
import { haptics } from '@/haptics';
import { makeStyles, space, useTheme } from '@/theme';

const RANGES: { key: ReportRange; label: string }[] = [
  { key: '24h', label: '24 hours' },
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
];

/** What's inside, in the report's own order (server app/reports.py). */
const CONTENTS = [
  'The connection chart, with outages marked',
  'Ping results for the router, the internet and tested devices',
  'Every outage, how long it lasted and why',
  'The health grade and what lowered it',
  'Security advice: what to fix first, then router settings',
  'Every device: address, maker, trusted or not',
];

/**
 * Network report (plan, Section 4.7; required Features 4 and 5): choose a range from a grouped
 * list, make the PDF, then open it from the result row to save, share or print. Any member can
 * make one.
 */
export default function ReportScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { site: siteId } = useLocalSearchParams<{ site: string }>();
  const { circle } = useCurrentCircle();
  const site = useSites(circle?.id).data?.find((s) => s.id === siteId);
  const create = useCreateReport(siteId);
  const [range, setRange] = useState<ReportRange>('7d');
  const [made, setMade] = useState<Report | null>(null);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);

  function make() {
    setMade(null);
    setOpenError(null);
    create.mutate(range, {
      onSuccess: (report) => {
        haptics.confirm();
        setMade(report);
      },
      onError: haptics.reject,
    });
  }

  async function open(report: Report) {
    setOpening(true);
    setOpenError(null);
    try {
      await openReport(report.id);
    } catch (e) {
      setOpenError(e instanceof Error ? e.message : 'The PDF didn’t open. Try again.');
    } finally {
      setOpening(false);
    }
  }

  return (
    <PushedPage>
      <View style={styles.intro}>
        <Text role="title1" accessibilityRole="header">
          {site ? `${site.name} report` : 'Network report'}
        </Text>
        <Text role="body" color="text2">
          A PDF to keep, share with your internet provider or print.
        </Text>
      </View>

      <GroupedSection header="It covers">
        {CONTENTS.map((line) => (
          <Row key={line} title={line} />
        ))}
      </GroupedSection>

      <GroupedSection header="Report range">
        {RANGES.map((r) => {
          const on = r.key === range;
          return (
            <Row
              key={r.key}
              title={r.label}
              chevron={false}
              end={on ? <Icon name="checkmark" size={20} color={colors.accentInk} weight={2.25} /> : undefined}
              onPress={() => setRange(r.key)}
              accessibilityLabel={on ? `${r.label}, selected` : r.label}
            />
          );
        })}
      </GroupedSection>

      <Button
        label={made ? 'Make it again' : 'Make the PDF'}
        variant={made ? 'tinted' : 'filled'}
        onPress={make}
        loading={create.isPending}
      />

      {create.isError ? (
        <Text role="footnote" color="red" accessibilityRole="alert">
          {create.error.message}
        </Text>
      ) : null}

      {made ? (
        <GroupedSection header="Your report" footer="Opens in your browser, where you can save, share or print it.">
          <Row
            icon="doc"
            title={made.filename}
            subtitle={`${day(made.range_start)} to ${day(made.range_end)}`}
            end={opening ? <Loader label="Opening the PDF" /> : <StatusChip tone="ok" label="Ready" />}
            onPress={() => void open(made)}
            disabled={opening}
            accessibilityLabel={`Open the PDF, ${made.filename}`}
            accessibilityHint="Opens the report in your browser, where you can save, share or print it"
          />
        </GroupedSection>
      ) : null}
      {openError ? (
        <Text role="footnote" color="red" accessibilityRole="alert">
          {openError}
        </Text>
      ) : null}
    </PushedPage>
  );
}

const useStyles = makeStyles(() => ({
  intro: { gap: space.s2, paddingTop: space.s2 },
}));
