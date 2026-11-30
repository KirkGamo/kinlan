import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';

import type { DiagnoseResult } from '@/api/diagnose';
import { GroupedSection, Icon, Row, Sheet, StatusChip, Text, type ChipTone, type IconName } from '@/components/ui';
import { ms } from '@/features/overview/model';
import { makeStyles, motion, radius, space, useTheme } from '@/theme';

/** Plain names for the six checks, from the agent PC up to secure websites (briefs.md section 3). */
export const RUNGS = [
  'The agent PC’s connection',
  'Router on the network',
  'Router answers',
  'Internet provider',
  'Website names (DNS)',
  'Secure websites',
];

export type Step = DiagnoseResult['steps'][number];
type CheckStatus = 'pass' | 'fail' | 'skipped' | 'waiting' | 'none';

const WORD: Record<CheckStatus, string> = {
  pass: 'Passed',
  fail: 'Failed',
  skipped: 'Skipped: an earlier check failed',
  waiting: 'Waiting',
  none: 'Not checked yet',
};

/** The one-word state on the right of a row; the subtitle carries the longer words. */
const SHORT: Record<CheckStatus, string> = {
  pass: 'Passed',
  fail: 'Failed',
  skipped: 'Skipped',
  waiting: 'Waiting',
  none: 'Not checked',
};

const LOOK: Record<Exclude<CheckStatus, 'waiting'>, { icon: IconName; color: 'green' | 'red' | 'text2' }> = {
  pass: { icon: 'checkmark', color: 'green' },
  fail: { icon: 'xmark', color: 'red' },
  skipped: { icon: 'minus', color: 'text2' },
  none: { icon: 'minus', color: 'text2' },
};

/**
 * A check's live state: a spinner while the run is going (a still dot under Reduce Motion), then
 * a checkmark or cross with its word. `muted` draws a pass in the secondary colour: the agent is
 * offline, so an old pass isn't shown in green.
 */
function CheckState({ state, muted }: { state: CheckStatus; muted?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const reduce = useReducedMotion();
  if (state === 'waiting') {
    return (
      <View style={styles.state}>
        {reduce ? (
          <Icon name="dot" size={14} color={colors.secondaryLabel} />
        ) : (
          <ActivityIndicator size="small" color={colors.secondaryLabel} />
        )}
        <Text role="footnote" color="text2">
          {SHORT.waiting}
        </Text>
      </View>
    );
  }
  const look = LOOK[state];
  const color = muted && look.color === 'green' ? 'text2' : look.color;
  return (
    <View style={styles.state}>
      <Icon name={look.icon} size={16} color={colors[color]} weight={2.4} />
      <Text role="footnote" color={color} strong>
        {SHORT[state]}
      </Text>
    </View>
  );
}

const TONE: Record<Step['status'], { tone: ChipTone; label: string }> = {
  pass: { tone: 'ok', label: 'Passed' },
  fail: { tone: 'down', label: 'Failed' },
  skipped: { tone: 'neutral', label: 'Skipped' },
};

/**
 * The six checks as an inset grouped list. Each row says its state live; with `onOpen`, a
 * finished check opens its technical detail. Rows fade in one after another when a result
 * arrives (not under Reduce Motion).
 */
export function ChecksSection({
  result,
  running,
  muted,
  detail = true,
  animate = true,
}: {
  result: DiagnoseResult | undefined;
  running: boolean;
  muted?: boolean;
  /** Tap a check for its detail (a sheet). Off inside another sheet. */
  detail?: boolean;
  animate?: boolean;
}) {
  const reduce = useReducedMotion();
  const [open, setOpen] = useState<Step | null>(null);
  const [shown, setShown] = useState<Step | null>(null);
  const tappable = detail && !!result && !running;
  return (
    <>
      <GroupedSection header="The six checks" footer={tappable ? 'Tap a check for its details.' : undefined}>
        {RUNGS.map((name, i) => {
          const n = i + 1;
          const step = result?.steps.find((s) => s.n === n);
          const state: CheckStatus = running ? 'waiting' : (step?.status ?? 'none');
          const row = (
            <Row
              title={name}
              // While waiting the state sits on the right already; don't repeat it underneath.
              subtitle={step?.summary || (state === 'waiting' ? undefined : WORD[state])}
              end={<CheckState state={state} muted={muted} />}
              onPress={
                tappable && step
                  ? () => {
                      setShown(step);
                      setOpen(step);
                    }
                  : undefined
              }
              accessibilityLabel={`Step ${n}, ${name}: ${WORD[state]}. ${step?.summary ?? ''}`}
              accessibilityHint={tappable && step ? 'Shows the technical detail' : undefined}
            />
          );
          return (
            <Animated.View key={n} entering={animate && !reduce && result ? FadeIn.delay(i * motion.lightStagger).duration(motion.small) : undefined}>
              {row}
            </Animated.View>
          );
        })}
      </GroupedSection>
      {detail ? <CheckDetail step={shown} open={open != null} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

/** One check's technical detail: what the agent ran, what it saw, and how long it took. */
function CheckDetail({ step, open, onClose }: { step: Step | null; open: boolean; onClose: () => void }) {
  const styles = useStyles();
  const t = step ? TONE[step.status] : null;
  return (
    <Sheet
      open={open && !!step}
      onClose={onClose}
      title={step ? (RUNGS[step.n - 1] ?? step.name) : ''}
      meta={t ? <StatusChip tone={t.tone} label={t.label} /> : undefined}>
      {step ? (
        <View style={styles.detail}>
          {step.summary ? (
            <Text role="body">{step.summary}</Text>
          ) : null}
          <View style={styles.panel}>
            <Text role="footnote" color="text2">
              {`${step.name} · ${step.layer}`}
            </Text>
            <Text role="subheadline" selectable>
              {step.detail || 'No details recorded.'}
            </Text>
          </View>
          {step.ms != null ? (
            <Text role="footnote" color="text2" tabular>
              {`Diagnose took ${ms(step.ms)} on this check.`}
            </Text>
          ) : null}
        </View>
      ) : null}
    </Sheet>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  state: { flexDirection: 'row', alignItems: 'center', gap: space.s1, flexShrink: 0 },
  detail: { gap: space.s3, paddingBottom: space.s4 },
  panel: {
    gap: space.s1,
    backgroundColor: colors.tertiaryGroupedBackground,
    borderRadius: radius.inner,
    borderCurve: 'continuous',
    padding: space.s3,
  },
}));
