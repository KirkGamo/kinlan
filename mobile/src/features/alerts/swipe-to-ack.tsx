import type { ReactNode } from 'react';
import { View } from 'react-native';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { interpolate, useAnimatedStyle, type SharedValue, Extrapolation } from 'react-native-reanimated';

import { Icon, Text } from '@/components/ui';
import { haptics } from '@/haptics';
import { makeStyles, space, useTheme } from '@/theme';

/** The panel revealed under the row; letting go past most of it acknowledges. */
const PANEL = 148;
const ACK_AT = PANEL * 0.7;

/**
 * Swipe an open alert to the right to acknowledge it: a check and "Acknowledge" show underneath
 * and, past the threshold, letting go acknowledges (the row then leaves the list, with Undo). A
 * shortcut only: the row's Acknowledge button and its TalkBack action do the same.
 *
 * Built on the gesture library's own swipeable, which hands vertical movement to the list's
 * scroll (it only claims a drag that is clearly sideways), so a fling that starts on a row scrolls.
 */
export function SwipeToAck({ onAck, enabled = true, children }: { onAck: () => void; enabled?: boolean; children: ReactNode }) {
  return (
    <Swipeable
      enabled={enabled}
      friction={1}
      leftThreshold={ACK_AT}
      overshootLeft={false}
      dragOffsetFromLeft={14}
      renderLeftActions={(progress) => <Under progress={progress} />}
      onSwipeableWillOpen={() => {
        haptics.tick();
        onAck();
      }}>
      {children}
    </Swipeable>
  );
}

function Under({ progress }: { progress: SharedValue<number> }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const fade = useAnimatedStyle(() => ({ opacity: interpolate(progress.get(), [0, 0.7], [0, 1], Extrapolation.CLAMP) }));
  return (
    <View style={styles.under} importantForAccessibility="no-hide-descendants">
      <Animated.View style={[styles.label, fade]}>
        <Icon name="checkmark" size={20} color={colors.tint} weight={2.25} />
        <Text role="subheadline" color="tint" strong>
          Acknowledge
        </Text>
      </Animated.View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  under: { width: PANEL, backgroundColor: colors.raised, justifyContent: 'center' },
  label: { flexDirection: 'row', alignItems: 'center', gap: space.s2, paddingHorizontal: space.card },
}));
