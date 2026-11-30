import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type TextInputProps,
  type TextStyle,
} from 'react-native';

import { FONT_FAMILY, makeStyles, radius, size, space, touch, type, useTheme } from '@/theme';

import { Icon } from './icons';
import { Text } from './text';

/**
 * Fields (DESIGN.md "Fields"): iOS inset grouped rows. Each row has a footnote label above a body
 * input, hairlines between rows inset to the text, and the error or hint inside its own row. A
 * Field on its own draws as a one-row group, so every field in the app looks the same.
 *
 * Android's EditText chrome (its background drawable, underline and padding) is switched off, and
 * on the web the focus outline is removed: focus shows as the label turning `tint` plus the caret.
 */

/** Where the group sits: on the grouped screen ground, or on a card or sheet (one step raised). */
export type FieldSurface = 'grouped' | 'card';

type Input = ComponentRef<typeof TextInput>;
type Chain = RefObject<Map<number, Input>>;
type RowInfo = { index: number; count: number; chain: Chain };

const RowContext = createContext<RowInfo | null>(null);

// Row geometry. The label and input heights follow the text size, so the eye button can be centred
// on the input line before the first layout pass; onLayout corrects it if the label wraps.
const PAD_TOP = space.s2;
const LABEL_GAP = space.s1 / 2;
const INPUT_EXTRA = space.s1 / 2; // a little air around the body line, so descenders never clip

export function FieldGroup({
  footer,
  surface = 'grouped',
  children,
}: {
  /** A footnote under the group. */
  footer?: string;
  surface?: FieldSurface;
  children: ReactNode;
}) {
  const styles = useStyles();
  const chain = useRef(new Map<number, Input>());
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.section}>
      <View style={[styles.group, surface === 'card' && styles.groupOnCard]}>
        {rows.map((row, i) => (
          <RowContext.Provider key={row.key ?? i} value={{ index: i, count: rows.length, chain }}>
            {row}
          </RowContext.Provider>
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

export type FieldProps = Pick<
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
  /** A secondary line under the input (hidden while an error shows). */
  hint?: string;
  /** A password: the input is masked and an eye button shows or hides it. */
  secret?: boolean;
  /** Only for a Field outside a FieldGroup: the surface it sits on. */
  surface?: FieldSurface;
};

/**
 * One field row. Inside a FieldGroup, `returnKeyType="next"` (the default when a row follows)
 * moves focus to the next row; the last row's own `onSubmitEditing` submits the form.
 */
export function Field(props: FieldProps) {
  const row = useContext(RowContext);
  if (!row) {
    return (
      <FieldGroup surface={props.surface}>
        <Field {...props} />
      </FieldGroup>
    );
  }
  return <FieldRow {...props} row={row} />;
}

function FieldRow({
  label,
  error,
  hint,
  secret,
  surface: _surface,
  row,
  returnKeyType,
  onSubmitEditing,
  autoComplete,
  ...input
}: FieldProps & { row: RowInfo }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(true);
  const ref = useRef<Input>(null);
  const { index, count, chain } = row;
  const hasNext = index < count - 1;
  const returnKey = returnKeyType ?? (hasNext ? 'next' : undefined);
  const goesNext = returnKey === 'next' && !onSubmitEditing;

  useEffect(() => {
    const inputs = chain.current;
    if (ref.current) inputs.set(index, ref.current);
    return () => {
      inputs.delete(index);
    };
  }, [chain, index]);

  const submit: TextInputProps['onSubmitEditing'] = (e) => {
    if (onSubmitEditing) return onSubmitEditing(e);
    if (!goesNext) return;
    const later = [...chain.current.keys()].filter((i) => i > index).sort((a, b) => a - b);
    if (later.length) chain.current.get(later[0])?.focus();
  };

  // The input line's height, and where it starts in the row (estimated, then measured).
  const inputHeight = Math.ceil((type.body.lineHeight + INPUT_EXTRA) * fontScale);
  const [lineTop, setLineTop] = useState<number | null>(null);
  const top = lineTop ?? PAD_TOP + Math.ceil(type.footnote.lineHeight * fontScale) + LABEL_GAP;
  const onLineLayout = (e: LayoutChangeEvent) => setLineTop(e.nativeEvent.layout.y);
  // Keep the 44/48 eye target inside the row, so Android delivers every touch on it.
  const padBottom = Math.max(space.s3, Math.ceil(touch.min / 2 - inputHeight / 2));
  const geometry = {
    row: { paddingBottom: padBottom },
    input: { height: inputHeight },
    eye: { top: top + inputHeight / 2 - touch.min / 2 },
  };

  const message = error || hint;
  return (
    <View style={[styles.row, geometry.row]}>
      {index === 0 ? null : <View style={styles.separator} />}
      <Text role="footnote" color={error ? 'red' : focused ? 'tint' : 'text2'}>
        {label}
      </Text>
      <View style={[styles.line, secret && styles.lineWithEye]} onLayout={onLineLayout}>
        <TextInput
          {...input}
          ref={ref}
          autoComplete={autoComplete}
          // Password managers still fill the fields that name a type; the others opt out, which
          // also keeps Android's autofill highlight off them.
          importantForAutofill={autoComplete && autoComplete !== 'off' ? 'yes' : 'no'}
          returnKeyType={returnKey}
          submitBehavior={goesNext ? 'submit' : undefined}
          onSubmitEditing={submit}
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          secureTextEntry={secret && hidden}
          autoCorrect={false}
          placeholderTextColor={colors.tertiaryLabel}
          selectionColor={colors.tint}
          cursorColor={colors.tint}
          underlineColorAndroid="transparent"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.input, geometry.input]}
        />
      </View>
      {message ? (
        <View style={styles.message}>
          {error ? <Icon name="alert" size={15} color={colors.red} weight={2} style={styles.messageIcon} /> : null}
          <Text
            role="footnote"
            color={error ? 'red' : 'text2'}
            accessibilityRole={error ? 'alert' : undefined}
            accessibilityLiveRegion={error ? 'polite' : undefined}>
            {message}
          </Text>
        </View>
      ) : null}
      {secret ? (
        <Pressable
          onPress={() => setHidden((h) => !h)}
          accessibilityRole="button"
          accessibilityLabel={hidden ? 'Show password' : 'Hide password'}
          style={({ pressed }) => [styles.eye, geometry.eye, pressed && styles.pressed]}>
          <Icon name={hidden ? 'eye' : 'eyeSlash'} size={22} color={colors.text2} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** The web draws a focus box around inputs; the label colour and caret carry focus instead. */
const NO_WEB_OUTLINE = (Platform.OS === 'web' ? { outlineStyle: 'none' } : {}) as TextStyle;

const useStyles = makeStyles(({ colors }) => ({
  section: { gap: space.s2 - 2 },
  group: {
    backgroundColor: colors.secondaryGroupedBackground,
    borderRadius: radius.group,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  groupOnCard: { backgroundColor: colors.tertiaryGroupedBackground },
  footer: { paddingHorizontal: space.s4 },
  row: {
    minHeight: size.row + space.s2, // 52: a label line over a body line
    paddingTop: PAD_TOP,
    paddingHorizontal: space.s4,
    gap: LABEL_GAP,
  },
  separator: {
    position: 'absolute',
    top: 0,
    left: space.s4,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.separator,
  },
  line: { flexDirection: 'row', alignItems: 'center' },
  // Room for the eye button, which sits on the row so its whole target stays touchable.
  lineWithEye: { paddingRight: touch.min - space.s3 },
  input: {
    flex: 1,
    color: colors.label,
    fontFamily: FONT_FAMILY,
    fontSize: type.body.fontSize,
    fontWeight: type.body.fontWeight,
    letterSpacing: type.body.letterSpacing,
    // Android's EditText chrome: no drawable, no padding, text centred on the line.
    backgroundColor: 'transparent',
    padding: 0,
    margin: 0,
    borderWidth: 0,
    textAlignVertical: 'center',
    includeFontPadding: false,
    ...NO_WEB_OUTLINE,
  },
  message: { flexDirection: 'row', alignItems: 'flex-start', gap: space.s1, paddingTop: space.s1 / 2 },
  messageIcon: { marginTop: 1 },
  eye: {
    position: 'absolute',
    right: space.s1,
    width: touch.min,
    height: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.6 },
}));
