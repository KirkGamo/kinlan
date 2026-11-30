import { Pressable } from 'react-native';

import { Icon, Text } from '@/components/ui';
import { makeStyles, radius, space, touch, useTheme } from '@/theme';

const HEIGHT = 34;

/**
 * Diagnose in the nav bar (plan section 3): a compact tinted button that stays put while the
 * large title collapses. The glyph is in `tint`; the word is in the label colour, since amber text
 * on the yellow-tinted fill over the grey ground measures about 4.1:1 in light, under 4.5:1.
 * Drawn 34 pt tall, it reaches the 44/48 target with hit slop.
 */
export function DiagnoseButton({ onPress, canRun }: { onPress: () => void; canRun: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Diagnose"
      accessibilityHint={canRun ? 'Runs the six checks to find where the network breaks' : 'Shows the last check of where the network breaks'}
      hitSlop={{ top: (touch.min - HEIGHT) / 2, bottom: (touch.min - HEIGHT) / 2, left: space.s1, right: space.s1 }}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
      <Icon name="pulse" size={18} color={colors.tint} weight={2.25} />
      <Text role="subheadline" strong>
        Diagnose
      </Text>
    </Pressable>
  );
}

const useStyles = makeStyles(({ tints }) => ({
  button: {
    minHeight: HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s1 + 2,
    paddingHorizontal: space.s3,
    borderRadius: radius.button,
    borderCurve: 'continuous',
    backgroundColor: tints.yellow,
  },
  pressed: { opacity: 0.7 },
}));
