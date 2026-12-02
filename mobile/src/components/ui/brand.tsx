import { useEffect, useState } from 'react';
import { Text as RNText, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { FONT_FAMILY, makeStyles, motion, space, useTheme } from '@/theme';
import { decorative } from './svg-a11y';
import { Text } from './text';

/** The KinLAN mark: five status lights bent into an arc (docs/design/brand.md). */
const ARC: [number, number][] = [
  [14, 51.4],
  [34.6, 35.6],
  [60, 30],
  [85.4, 35.6],
  [106, 51.4],
];

export function Mark({ width = 120 }: { width?: number }) {
  const { colors } = useTheme();
  return (
    <Svg width={width} height={(width * 50) / 120} viewBox="0 16 120 50" {...decorative}>
      {ARC.map(([cx, cy]) => (
        <Circle key={cx} cx={cx} cy={cy} r={9} fill={colors.yellow} />
      ))}
    </Svg>
  );
}

/**
 * "kin" + "LAN" (brand.md section 2): the logo, so it keeps its own proportions instead of a
 * type role. "LAN" is about half the height of "kin", in yellow, widely tracked.
 */
export function Wordmark({ size = 44 }: { size?: number }) {
  const styles = useStyles();
  return (
    <View style={styles.wordmark} accessible accessibilityRole="header" accessibilityLabel="KinLAN">
      <RNText style={[styles.kin, { fontSize: size, lineHeight: size * 1.1, letterSpacing: -size * 0.036 }]}>
        kin
      </RNText>
      <RNText style={[styles.lan, { fontSize: size * 0.52, letterSpacing: size * 0.11 }]}>LAN</RNText>
    </View>
  );
}

function Dot({ index, color }: { index: number; color: string }) {
  const styles = useStyles();
  const reduce = useReducedMotion();
  const lit = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    lit.value = withDelay(
      index * motion.lightStagger,
      withRepeat(withSequence(withTiming(1, { duration: 200 }), withTiming(0, { duration: 700 })), -1),
    );
  }, [index, lit, reduce]);
  const style = useAnimatedStyle(() => ({ opacity: 0.35 + lit.value * 0.65 }));
  return <Animated.View style={[styles.dot, { backgroundColor: color }, reduce ? styles.dotStill : style]} />;
}

/** How long a request may run before we explain that the server may be waking up. */
export const SLOW_AFTER_MS = 5_000;
export const SLOW_HINT = 'Waking up KinLAN’s server. The first visit of the day can take up to a minute.';

/** True once `active` has stayed true for `ms`; false again as soon as it turns false. */
export function useAfter(ms: number, active = true) {
  const [passed, setPassed] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setPassed(true), ms);
    return () => {
      clearTimeout(timer);
      setPassed(false); // the next wait starts from zero
    };
  }, [ms, active]);
  return active && passed;
}

/** The "server is waking up" line, shown only after `active` has lasted a few seconds. */
export function SlowHint({ active }: { active: boolean }) {
  const slow = useAfter(SLOW_AFTER_MS, active);
  if (!slow) return null;
  return (
    <Text role="bodySmall" color="text2" align="center" accessibilityLiveRegion="polite">
      {SLOW_HINT}
    </Text>
  );
}

/**
 * Loading: five lights blinking in sequence instead of a spinner (brand.md section 6). Yellow by
 * default; on a yellow button they take the button's black (`onYellow`) so they stay visible.
 * `slowHint` adds a visible line after a few seconds, for loads that may wait on a cold server.
 */
export function Loader({
  label = 'Loading',
  color,
  slowHint = false,
}: {
  label?: string;
  color?: string;
  slowHint?: boolean;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  // Yellow dots in both appearances; the label and the slow hint say what is happening.
  const dot = color ?? colors.accent;
  const dots = (
    <View style={styles.loader} accessibilityRole="progressbar" accessibilityLabel={label}>
      {[0, 1, 2, 3, 4].map((i) => (
        <Dot key={i} index={i} color={dot} />
      ))}
    </View>
  );
  if (!slowHint) return dots;
  return (
    <View style={styles.withHint}>
      {dots}
      <SlowHint active />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  wordmark: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: space.s1 },
  kin: { fontFamily: FONT_FAMILY, fontWeight: '700', color: colors.text },
  lan: { fontFamily: FONT_FAMILY, fontWeight: '700', color: colors.accent },
  loader: { flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dotStill: { opacity: 0.8 },
  withHint: { alignItems: 'center', gap: space.s3 },
}));
