import { Pressable, ScrollView } from 'react-native';

import { haptics } from '@/haptics';
import { makeStyles, radius, space, touch } from '@/theme';

import { SegmentedControl } from './segmented-control';
import { Text } from './text';

/** The older name for the segmented control (People | Status | Map); same props. */
export const Segmented = SegmentedControl;

/**
 * A row of toggle chips; one is selected. `fill` (yellow) for settings and types, `filter`
 * (inverted when on) for list filters, `outline` (a tinted ring) for "Whose is this?".
 */
export function Chips<K extends string>({
  options,
  value,
  onChange,
  label,
  disabled,
  variant = 'fill',
}: {
  options: { key: K; label: string }[];
  value: K | null;
  onChange: (key: K) => void;
  label: string;
  disabled?: boolean;
  variant?: 'fill' | 'filter' | 'outline';
}) {
  const styles = useStyles();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} accessibilityLabel={label}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            disabled={disabled}
            onPress={() => pick(o.key, value, onChange)}
            hitSlop={{ top: (touch.min - 34) / 2, bottom: (touch.min - 34) / 2 }}
            accessibilityRole="button"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on, disabled }}
            style={({ pressed }) => [
              styles.chip,
              on && (variant === 'filter' ? styles.filterOn : variant === 'outline' ? styles.outlineOn : styles.chipOn),
              pressed && styles.pressed,
            ]}>
            <Text
              role="subheadline"
              strong={on}
              color={on ? (variant === 'fill' ? 'onYellow' : variant === 'filter' ? 'systemBackground' : 'accentInk') : 'text'}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** A different choice ticks; pressing the selected one again stays quiet. */
function pick<K extends string>(key: K, value: K | null, onChange: (key: K) => void) {
  if (key !== value) haptics.tick();
  onChange(key);
}

const useStyles = makeStyles(({ colors }) => ({
  chips: { gap: space.s2, paddingVertical: 2 },
  chip: {
    minHeight: 34,
    paddingHorizontal: space.s4 - 2,
    justifyContent: 'center',
    borderRadius: radius.pill,
    backgroundColor: colors.raised,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  chipOn: { backgroundColor: colors.yellow },
  filterOn: { backgroundColor: colors.label },
  outlineOn: { borderColor: colors.accent, backgroundColor: 'transparent' },
  pressed: { opacity: 0.7 },
}));
