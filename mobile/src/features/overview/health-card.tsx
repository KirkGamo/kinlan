import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import type { Deduction } from '@/api/circles';
import { decorative, Icon, InfoButton, Text } from '@/components/ui';
import { space, makeStyles, useTheme } from '@/theme';

import { GroupItem, InsetGroup } from './inset-group';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const ARC = 'M16 62 A40 40 0 0 1 96 62';
const ARC_LENGTH = 126; // half of a 40-unit circle, rounded up so the end cap is covered
const SWEEP_MS = 1_100;

/**
 * Health grade (briefs.md section 1) as an inset group: a gauge whose arc sweeps (in yellow) while
 * the score counts up, the largest reason, and a "Why this grade?" row that lists every deduction
 * as rows in place. The grading scale is behind the info button by the header.
 */
export function HealthCard({
  score,
  grade,
  summary,
  deductions,
  sweepKey,
  onDevices,
}: {
  score: number;
  grade: string;
  summary: string;
  deductions: Deduction[];
  sweepKey: string;
  /** Opens the devices to review: the "new devices" reason becomes a link. */
  onDevices?: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const progress = useSharedValue(reduce ? score / 100 : 0);
  const shown = useCountUp(score, reduce, sweepKey);

  useEffect(() => {
    const to = Math.max(0, Math.min(1, score / 100));
    progress.value = reduce ? to : withTiming(to, { duration: SWEEP_MS, easing: Easing.out(Easing.cubic) });
  }, [score, reduce, progress, sweepKey]);

  const arc = useAnimatedProps(() => ({ strokeDashoffset: ARC_LENGTH * (1 - progress.value) }));

  return (
    <InsetGroup
      header="Health"
      info={
        <InfoButton
          topic="the health grade"
          title="Health grade"
          icon="shield"
          sentence="A score out of 100; lower means more problems in the last 24 hours."
          // The scale matches the server's app/health.py GRADES.
          bullets={['A: 90 or more', 'B: 80–89', 'C: 70–79', 'D: 60–69', 'F: under 60']}
          technical="Each problem in the last 24 hours takes points off. “Why this grade?” lists every deduction."
        />
      }>
      <View style={styles.top}>
        <Svg width={112} height={70} viewBox="0 0 112 70" {...decorative}>
          <Path d={ARC} fill="none" stroke={colors.unlit} strokeWidth={10} strokeLinecap="round" />
          <AnimatedPath
            d={ARC}
            fill="none"
            stroke={colors.accent}
            strokeWidth={10}
            strokeLinecap="round"
            strokeDasharray={`${ARC_LENGTH} ${ARC_LENGTH}`}
            animatedProps={arc}
          />
        </Svg>
        <View style={styles.score} accessible accessibilityLabel={`Health ${score} out of 100, grade ${grade}. ${summary}`}>
          <View style={styles.number}>
            <Text role="largeTitle" tabular>
              {String(shown)}
            </Text>
            <Text role="footnote" color="text2" tabular>
              {` / 100 · ${grade}`}
            </Text>
          </View>
          <Text role="footnote" color="text2">
            {summary}
          </Text>
        </View>
      </View>
      <GroupItem
        title={open ? 'Hide the reasons' : 'Why this grade?'}
        chevron={false}
        end={<Icon name={open ? 'chevronUp' : 'chevronDown'} size={16} color={colors.accentInk} weight={2.4} />}
        onPress={() => setOpen((o) => !o)}
        accessibilityState={{ expanded: open }}
      />
      {open
        ? deductions.length === 0
          ? [<GroupItem key="none" title="No deductions: every factor is healthy." end={<Points points={0} />} />]
          : deductions.map((d) =>
              d.factor === 'devices' && onDevices ? (
                <GroupItem
                  key={d.factor}
                  title={d.reason}
                  subtitle="Tap to review them in Devices."
                  end={<Points points={d.points} />}
                  onPress={onDevices}
                  accessibilityLabel={`${d.reason} Minus ${d.points} points.`}
                  accessibilityHint="Opens Devices to review them"
                />
              ) : (
                <GroupItem key={d.factor} title={d.reason} subtitle={d.detail || undefined} end={<Points points={d.points} />} />
              ),
            )
        : null}
    </InsetGroup>
  );
}

/** Points lost, in orange; none, in green, always with the number as the word. */
function Points({ points }: { points: number }) {
  return (
    <Text role="headline" color={points ? 'orange' : 'green'} tabular>
      {points ? `−${points}` : '0'}
    </Text>
  );
}

/** Counts from 0 to `to` with an ease-out cubic; instant under Reduce Motion. */
function useCountUp(to: number, reduce: boolean, key: string): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (reduce) return;
    const start = Date.now();
    let frame = 0;
    const step = () => {
      const p = Math.min(1, (Date.now() - start) / SWEEP_MS);
      setValue(Math.round(to * (1 - (1 - p) ** 3)));
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [to, reduce, key]);
  return reduce ? to : value;
}

const useStyles = makeStyles(() => ({
  top: { flexDirection: 'row', alignItems: 'center', gap: space.s4, padding: space.card },
  score: { flex: 1, gap: 2 },
  number: { flexDirection: 'row', alignItems: 'baseline' },
}));
