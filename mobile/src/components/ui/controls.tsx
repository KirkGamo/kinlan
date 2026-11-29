import { useState } from 'react';
import { Pressable, TextInput, View, type TextInputProps } from 'react-native';

import { FONT_FAMILY, makeStyles, radius, size, space, touch, type, useTheme } from '@/theme';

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
  const fg = v === 'filled' ? colors.onYellow : v === 'destructive' ? colors.red : colors.tint;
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
          <Text role="headline" color={v === 'filled' ? 'onYellow' : v === 'destructive' ? 'red' : 'tint'}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

type FieldProps = Pick<
  TextInputProps,
  | 'value'
  | 'onChangeText'
  | 'autoComplete'
  | 'textContentType'
  | 'keyboardType'
  | 'autoCapitalize'
  | 'returnKeyType'
  | 'autoFocus'
  | 'onSubmitEditing'
  | 'placeholder'
> & {
  label: string;
  error?: string | null;
  hint?: string;
  secret?: boolean;
};

/** A labelled text field with an error line and, for passwords, a Show/Hide toggle. */
export function TextField({ label, error, hint, secret, ...input }: FieldProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(true);
  return (
    <View style={styles.field}>
      <Text role="footnote" color="text2">
        {label}
      </Text>
      <View style={[styles.box, focused && styles.boxFocused, error ? styles.boxError : null]}>
        <TextInput
          {...input}
          accessibilityLabel={label}
          accessibilityHint={hint}
          secureTextEntry={secret && hidden}
          autoCorrect={false}
          placeholderTextColor={colors.text2}
          selectionColor={colors.tint}
          cursorColor={colors.tint}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={styles.input}
        />
        {secret ? (
          <Pressable
            onPress={() => setHidden((h) => !h)}
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Show password' : 'Hide password'}
            style={styles.toggle}>
            <Text role="subheadline" color="tint">
              {hidden ? 'Show' : 'Hide'}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <Text role="footnote" color="red" accessibilityRole="alert">
          {error}
        </Text>
      ) : hint ? (
        <Text role="footnote" color="text2">
          {hint}
        </Text>
      ) : null}
    </View>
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
  field: { gap: space.s2 - 2 },
  box: {
    minHeight: touch.min + 2,
    flexDirection: 'row',
    alignItems: 'center',
    // A grey fill reads on the grouped ground, on cards and in sheets alike.
    backgroundColor: colors.raised,
    borderRadius: radius.field,
    borderCurve: 'continuous',
    borderWidth: 1.5,
    borderColor: 'transparent',
    paddingLeft: space.s4,
  },
  boxFocused: { borderColor: colors.tint },
  boxError: { borderColor: colors.red },
  input: {
    flex: 1,
    minHeight: touch.min,
    color: colors.label,
    fontFamily: FONT_FAMILY,
    fontSize: type.body.fontSize,
    fontWeight: type.body.fontWeight,
    paddingRight: space.s4,
  },
  toggle: { minHeight: touch.min, minWidth: touch.min, paddingHorizontal: space.s4, justifyContent: 'center' },
}));
