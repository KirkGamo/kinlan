import { useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';
import { View } from 'react-native';

import { useSites, useSiteSummary } from '@/api/circles';
import { canManage as manages, useCurrentCircle } from '@/api/selection';
import type { Command } from '@/api/devices';
import { isActive, useDiagnoses, useStartDiagnose, type DiagnoseResult } from '@/api/diagnose';
import { Button, ErrorCard, GroupedSection, Loader, Row, StatusChip, Text, type ChipTone } from '@/components/ui';
import { ChecksSection } from '@/features/diagnose/checks';
import { EarlierRuns } from '@/features/diagnose/earlier-runs';
import { NEXT } from '@/features/diagnose/next-steps';
import { PushedPage } from '@/features/history/pushed-page';
import { LightStrip } from '@/features/overview/light-strip';
import { clock, isStale, ms, SLOW_MS, type Light } from '@/features/overview/model';
import { useNow } from '@/hooks/use-now';
import { haptics } from '@/haptics';
import { makeStyles, size, space } from '@/theme';
import { keys } from '@/api/keys';

const UNLIT: Light[] = Array.from({ length: 5 }, () => ({ state: 'unlit', value: '—' }));

/**
 * Diagnose (briefs.md section 3): "Where exactly is the problem?" Runs the agent's six checks,
 * then answers in one headline with a status chip, the five lights, what to do, and the six
 * checks as a grouped list (tap one for its technical detail).
 */
export default function DiagnoseScreen() {
  const styles = useStyles();
  const { site: siteId, run } = useLocalSearchParams<{ site: string; run?: string }>();
  const { circle } = useCurrentCircle();
  const canManage = manages(circle);
  const siteName = useSites(circle?.id).data?.find((s) => s.id === siteId)?.name;
  const summary = useSiteSummary(siteId, true, 15_000);
  const now = useNow(10_000);
  const stale = summary.data ? isStale(summary.data, now) : false;
  const runs = useDiagnoses(siteId);
  const start = useStartDiagnose(siteId);
  const client = useQueryClient();

  const latest = runs.data?.[0];
  const running = start.isPending || isActive(latest);
  const lastDone = runs.data?.find((c) => c.status === 'done');

  // Opening Diagnose from the FAB starts a run once (briefs.md section 1).
  const autoStarted = useRef(false);
  const { mutate: startRun } = start;
  useEffect(() => {
    if (run !== '1' || autoStarted.current || !runs.isSuccess || !canManage || stale) return;
    autoStarted.current = true;
    if (!isActive(runs.data?.[0])) startRun();
  }, [run, runs.isSuccess, runs.data, canManage, stale, startRun]);

  // The end of a run watched here: confirm when all six pass, reject on a root cause or no result.
  const wasRunning = useRef(false);
  useEffect(() => {
    if (running) {
      wasRunning.current = true;
      return;
    }
    if (!wasRunning.current || !latest) return;
    wasRunning.current = false;
    const cause = (latest.result as DiagnoseResult | undefined)?.root_cause_step;
    if (latest.status === 'done' && !cause) haptics.confirm();
    else haptics.reject();
  }, [running, latest]);

  // A finished run changes the Overview's DNS and Web lights: refresh the site summary.
  const doneId = lastDone?.id;
  useEffect(() => {
    if (doneId) void client.invalidateQueries({ queryKey: keys.summary(siteId) });
  }, [doneId, siteId, client]);

  if (runs.isPending) {
    return (
      <PushedPage>
        <View style={styles.loading}>
          <Loader label="Loading diagnoses" slowHint />
        </View>
      </PushedPage>
    );
  }
  if (runs.isError) {
    return (
      <PushedPage>
        <ErrorCard message={runs.error.message} onRetry={() => void runs.refetch()} />
      </PushedPage>
    );
  }

  const shown = running ? undefined : lastDone;
  const result = shown?.result as DiagnoseResult | undefined;
  const answer = verdict({ latest, running, result, rtt: stale ? null : summary.data?.internet?.rtt_ms });
  // Stale is never green (DESIGN.md): with the agent offline, the lights stay unlit and an old
  // pass reads in grey; the time beside the chip says how old it is.
  const tone: ChipTone = stale && answer.tone === 'ok' ? 'neutral' : answer.tone;

  // The headline says how it went; the header says where (polish, #96).
  const headerSub = running ? `${siteName ?? 'This site'} · running the checks…` : (siteName ?? '');

  return (
    <PushedPage>
      <Stack.Screen options={{ headerTitle: () => <HeaderTitle sub={headerSub} /> }} />

      <View style={styles.answer}>
        <View style={styles.meta}>
          {running ? (
            <>
              <Loader label={answer.chip} />
              <Text role="footnote" color="text2">
                {answer.chip}
              </Text>
            </>
          ) : (
            <StatusChip tone={tone} label={answer.chip} />
          )}
          {!running && shown?.finished_at ? (
            <Text role="footnote" color={stale ? 'orange' : 'text2'} tabular>
              {`Checked ${clock(shown.finished_at)}`}
            </Text>
          ) : null}
        </View>
        <Text role="title1" accessibilityRole="header">
          {answer.title}
        </Text>
        {answer.text ? (
          <Text role="body" color="text2">
            {answer.text}
          </Text>
        ) : null}
      </View>

      <LightStrip lights={result && !stale ? toLights(result) : UNLIT} igniteKey={shown?.id ?? 'none'} />

      {answer.next ? (
        <GroupedSection header="What to do">
          <Row title={answer.next} />
        </GroupedSection>
      ) : null}

      {canManage && !stale ? (
        <Button label={lastDone ? 'Run again' : 'Run diagnose'} onPress={() => start.mutate()} loading={running} />
      ) : null}
      {!canManage ? (
        <Text role="footnote" color="text2">
          {`An owner or admin of this Circle can run a diagnose.${lastDone ? ' This is the last result.' : ''}`}
        </Text>
      ) : null}
      {canManage && stale ? (
        <Text role="footnote" color="text2">
          {`The agent is offline, so a new diagnose can’t run.${lastDone ? ' This is the last result.' : ''}`}
        </Text>
      ) : null}
      {start.isError ? (
        <Text role="footnote" color="red" accessibilityRole="alert">
          {start.error.message}
        </Text>
      ) : null}

      <ChecksSection key={shown?.id ?? 'none'} result={result} running={running} muted={stale} />

      <EarlierRuns runs={(runs.data ?? []).filter((c) => c.id !== shown?.id && c.status === 'done')} />
    </PushedPage>
  );
}

type Answer = { tone: ChipTone; chip: string; title: string; text: string; next?: string };

/** The answer in words: the chip, the headline, a sentence, and for a failed check what to do. */
function verdict({
  latest,
  running,
  result,
  rtt,
}: {
  latest: Command | undefined;
  running: boolean;
  result: DiagnoseResult | undefined;
  /** The site's current internet round-trip time, to answer "is it slow?" after a clean run. */
  rtt: number | null | undefined;
}): Answer {
  if (running) {
    const waiting = latest?.status === 'pending';
    return {
      tone: 'neutral',
      chip: waiting ? 'Waiting for the agent' : 'Running',
      title: waiting ? 'Sending it to the agent…' : 'Checking your network…',
      text: waiting ? 'The agent PC picks this up within a few seconds when it’s on.' : 'This takes 2 to 15 seconds.',
    };
  }
  if (latest?.status === 'expired' || latest?.status === 'failed') {
    const expired = latest.status === 'expired';
    return {
      tone: 'neutral',
      chip: expired ? 'No answer' : 'Didn’t finish',
      title: expired ? 'The agent didn’t respond' : 'The diagnose didn’t finish',
      text: expired
        ? 'Is the agent PC on and connected? Turn it on, then run the diagnose again.'
        : 'Something interrupted the checks. Run the diagnose again.',
    };
  }
  if (result) {
    const failed = result.steps.find((s) => s.n === result.root_cause_step);
    if (failed) {
      return { tone: 'down', chip: `Step ${failed.n} failed`, title: failed.summary || result.summary, text: '', next: NEXT[failed.n] };
    }
    if (rtt != null && rtt > SLOW_MS) {
      return {
        tone: 'new',
        chip: 'Slow',
        title: 'Everything connects, but the internet is slow',
        text: `Replies take ${ms(rtt)} (normal is under ${SLOW_MS}). Your internet provider is the likely cause.`,
      };
    }
    return {
      tone: 'ok',
      chip: 'Healthy',
      title: 'Everything checks out',
      text:
        rtt != null
          ? `All six checks passed. Internet replies take ${ms(rtt)} (under ${SLOW_MS} ms is normal). If it still feels slow, it’s probably one device or weak Wi-Fi: run a ping test on it in Devices.`
          : 'All six checks passed, from the agent PC to secure websites.',
    };
  }
  return {
    tone: 'neutral',
    chip: 'Not run yet',
    title: 'Find where the network breaks',
    text: 'The agent checks six things in order, from the agent PC up to secure websites, and stops at the first one that fails.',
  };
}

/** The pushed screen's title with the site (or the run's progress) below it. */
function HeaderTitle({ sub }: { sub: string }) {
  return (
    <View>
      <Text role="headline" accessibilityRole="header">
        Diagnose
      </Text>
      {sub ? (
        <Text role="footnote" color="text2" numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
    </View>
  );
}

/** Six steps onto five lights (direction.md): Agent PC = 1, Router = 2 and 3, Internet = 4, DNS = 5, Web = 6. */
function toLights(r: DiagnoseResult): Light[] {
  const st = (n: number) => r.steps.find((s) => s.n === n);
  const light = (...ns: number[]): Light => {
    const steps = ns.map(st);
    if (steps.some((s) => s?.status === 'fail')) return { state: 'fail', value: 'Failing' };
    // A step's ms is how long the check took (several pings, a full HTTPS request), not
    // latency, so the lights say OK and the check details carry the measurements.
    if (steps.every((s) => s?.status === 'pass')) return { state: 'pass', value: 'OK' };
    return { state: 'unlit', value: 'Not checked' };
  };
  return [light(1), light(2, 3), light(4), light(5), light(6)];
}

const useStyles = makeStyles(() => ({
  loading: { minHeight: size.loading * 2, alignItems: 'center', justifyContent: 'center' },
  answer: { gap: space.s2, paddingTop: space.s2 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: space.s3, flexWrap: 'wrap' },
}));
