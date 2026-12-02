import { Pressable, View } from 'react-native';

import { makeStyles, radius, size, space, touch, useTheme } from '@/theme';

import { Loader } from './brand';
import { Icon, type IconName } from './icons';
import { Text } from './text';

/**
 * filled: the one primary action, yellow with a black label. tinted: a tinted fill with tinted
 * text, for secondary actions. plain: tinted text only. destructive: red text on a faint red fill.
 * The older names still work: primary → filled, ghost → tinted, danger → destructive.
 */
export type ButtonVariant = 'filled' | 'tinted' | 'plain' | 'destructive' | 'primary' | 'ghost' | 'danger';

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  /** A glyph before the label. */
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
};

const ALIAS = { primary: 'filled', ghost: 'tinted', danger: 'destructive' } as const;

/** An iOS button: 50 pt tall, 12-pt corners (not a pill), full width in its column. */
export function Button({ label, onPress, variant = 'filled', icon, loading, disabled, accessibilityHint }: ButtonProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const v = variant in ALIAS ? ALIAS[variant as keyof typeof ALIAS] : (variant as 'filled' | 'tinted' | 'plain' | 'destructive');
  const inactive = disabled || loading;
  const fg = v === 'filled' ? colors.onYellow : v === 'destructive' ? colors.red : v === 'tinted' ? colors.accentInk : colors.tint;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      style={({ pressed }) => [
        styles.button,
        styles[v],
        pressed && styles.pressed,
        disabled && !loading && styles.disabled,
      ]}>
      {loading ? (
        <Loader label={`${label}…`} color={fg} />
      ) : (
        <View style={styles.inner}>
          {icon ? <Icon name={icon} size={20} color={fg} weight={2} /> : null}
          <Text role="headline" color={v === 'filled' ? 'onYellow' : v === 'destructive' ? 'red' : v === 'tinted' ? 'accentInk' : 'tint'}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors, tints }) => ({
  button: {
    minHeight: Math.max(size.button, touch.min),
    borderRadius: radius.button,
    borderCurve: 'continuous',
    paddingHorizontal: space.s5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inner: { flexDirection: 'row', alignItems: 'center', gap: space.s2 },
  filled: { backgroundColor: colors.yellow },
  tinted: { backgroundColor: tints.yellow },
  plain: { backgroundColor: 'transparent' },
  destructive: { backgroundColor: tints.red },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.4 },
}));
