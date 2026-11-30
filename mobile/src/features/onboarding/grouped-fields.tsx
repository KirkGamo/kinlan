import { Link, type Href } from 'expo-router';
import { Children, createContext, isValidElement, useContext, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { Mark, Text, Wordmark } from '@/components/ui';
import { FONT_FAMILY, makeStyles, radius, space, touch, type, useTheme } from '@/theme';

const First = createContext(true);

/**
 * Fields as one inset group (iOS sign-in): each field a row with its label above the input,
 * hairlines between them, the error or hint inside its own row. A footer note can sit under it.
 */
export function FieldGroup({ footer, children }: { footer?: string; children: ReactNode }) {
  const styles = useStyles();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.section}>
      <View style={styles.group}>
        {rows.map((row, i) => (
          <First.Provider key={row.key ?? i} value={i === 0}>
            {row}
          </First.Provider>
        ))}
      </View>
      {footer ? (
        <View style={styles.footer}>
          <Text role="footnote" color="text2">
            {footer}
          </Text>
        </View>
      ) : null}
    </View>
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

/** One field row: the label turns `tint` while typing and red with an error, never colour alone. */
export function GroupedField({ label, error, hint, secret, ...input }: FieldProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const first = useContext(First);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(true);
  return (
    <View style={styles.row}>
      {first ? null : <View style={styles.separator} />}
      <View style={styles.line}>
        <View style={styles.fill}>
          <Text role="footnote" color={error ? 'red' : focused ? 'tint' : 'text2'}>
            {label}
          </Text>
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
        </View>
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

/** The centred brand block over a sign-in form: the arc mark, the wordmark, the large title. */
export function AuthHeader({ title, children }: { title: string; children?: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.brand}>
      <Mark width={72} />
      <Wordmark size={28} />
      <Text role="largeTitle" align="center" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** The plain secondary link under a form ("New to KinLAN? Create an account"), 44 pt tall. */
export function SwitchLink({ prompt, label, href }: { prompt: string; label: string; href: Href }) {
  const styles = useStyles();
  return (
    <Link href={href} replace asChild>
      <Pressable accessibilityRole="link" accessibilityLabel={`${prompt} ${label}`} style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
        <Text role="subheadline" color="text2" align="center">
          {`${prompt} `}
          <Text role="subheadline" color="tint" strong>
            {label}
          </Text>
        </Text>
      </Pressable>
    </Link>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  section: { gap: space.s2 - 2 },
  group: {
    backgroundColor: colors.secondaryGroupedBackground,
    borderRadius: radius.group,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  footer: { paddingHorizontal: space.s4 },
  row: { paddingHorizontal: space.s4, paddingVertical: space.s2, gap: space.s1 },
  separator: {
    position: 'absolute',
    top: 0,
    left: space.s4,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.separator,
  },
  line: { flexDirection: 'row', alignItems: 'center' },
  fill: { flex: 1 },
  input: {
    minHeight: touch.min - space.s2,
    color: colors.label,
    fontFamily: FONT_FAMILY,
    fontSize: type.body.fontSize,
    fontWeight: type.body.fontWeight,
    paddingVertical: space.s1,
  },
  toggle: { minHeight: touch.min, minWidth: touch.min, paddingHorizontal: space.s3, marginRight: -space.s3, alignItems: 'center', justifyContent: 'center' },
  link: { minHeight: touch.min, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  brand: { alignItems: 'center', gap: space.s3, paddingTop: space.s4 },
}));
