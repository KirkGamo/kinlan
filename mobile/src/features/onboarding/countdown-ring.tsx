import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { decorative, Text } from '@/components/ui';
import { makeStyles, useTheme } from '@/theme';

const SIZE = 64;
const STROKE = 5;
const R = (SIZE - STROKE) / 2;
const LENGTH = 2 * Math.PI * R;

/**
 * The pairing countdown as a ring (Fitness-style): the tinted arc is the time left, the time sits
 * in the middle in tabular figures. It steps once a second with the clock, so there is no motion to
 * soften for Reduce Motion.
 */
export function CountdownRing({ secondsLeft, total }: { secondsLeft: number; total: number }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const share = total > 0 ? Math.min(1, Math.max(0, secondsLeft / total)) : 0;
  const time = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`;
  return (
    <View style={styles.ring} accessible accessibilityLabel={`${Math.floor(secondsLeft / 60)} minutes ${secondsLeft % 60} seconds left`}>
      <Svg width={SIZE} height={SIZE} {...decorative}>
        <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={colors.fill} strokeWidth={STROKE} fill="none" />
        <Circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={R}
          stroke={colors.accent}
          strokeWidth={STROKE}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${LENGTH} ${LENGTH}`}
          strokeDashoffset={LENGTH * (1 - share)}
          // Start at twelve o'clock and run clockwise, like a timer.
          transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
        />
      </Svg>
      <View style={styles.center} pointerEvents="none">
        <Text role="footnote" strong tabular numberOfLines={1} fit>
          {time}
        </Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  ring: { width: SIZE, height: SIZE },
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
}));
