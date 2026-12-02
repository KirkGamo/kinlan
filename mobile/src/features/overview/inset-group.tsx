import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type AccessibilityRole, type AccessibilityState } from 'react-native';

import { Icon, SectionLabel, Text } from '@/components/ui';
import { haptics } from '@/haptics';
import { makeStyles, radius, space, touch, useTheme, type ColorToken } from '@/theme';

/**
 * An inset grouped section for Overview and its sheets (DESIGN.md "Grouped sections and rows"):
 * the header 16 dp in (matching the row text), rows on the grouped surface with 10-pt corners,
 * hairlines between rows inset to the text, and an optional footer note.
 *
 * It differs from the shared GroupedSection in three ways Overview needs: the header can carry a
 * count or a tinted cue on the right, rows can start with an avatar (`GroupItem`), and inside a
 * sheet (`onSheet`) the rows sit on the tertiary surface so they read against the sheet.
 * The shared `Row` works inside it too (it draws no separator of its own here).
 */
export function InsetGroup({
  header,
  end,
  endLink,
  info,
  footer,
  inset = space.s4,
  onSheet,
  children,
}: {
  header?: string;
  /** A short word on the right of the header: a count, "devices online". */
  end?: string;
  endLink?: boolean;
  /** An InfoButton beside the header. */
  info?: ReactNode;
  footer?: string;
  /** Where the hairline starts: the row text's left edge. */
  inset?: number;
  onSheet?: boolean;
  children: ReactNode;
}) {
  const styles = useStyles();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.section}>
      {header ? (
        <SectionLabel end={end} endLink={endLink} info={info}>
          {header}
        </SectionLabel>
      ) : null}
      <View style={[styles.group, onSheet && styles.onSheet]}>
        {rows.map((row, i) => (
          <Fragment key={row.key ?? i}>
            {i > 0 ? <View style={[styles.separator, { marginLeft: inset }]} /> : null}
            {row}
          </Fragment>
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

/**
 * A grouped row with a free start (an avatar) and tabular text: the shared Row's metrics (44 pt,
 * 48 dp on Android; body title, footnote subtitle; highlight when pressed; a chevron when it
 * opens something), plus the accessibility state Overview needs (radio, expanded).
 */
export function GroupItem({
  title,
  subtitle,
  start,
  end,
  chevron,
  tabular,
  titleColor = 'text',
  onPress,
  disabled,
  accessibilityRole = 'button',
  accessibilityLabel,
  accessibilityHint,
  accessibilityState,
}: {
  title: string;
  subtitle?: string;
  start?: ReactNode;
  end?: ReactNode;
  chevron?: boolean;
  tabular?: boolean;
  titleColor?: ColorToken;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityRole?: AccessibilityRole;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityState?: AccessibilityState;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const showChevron = chevron ?? !!onPress;
  const content = (pressed: boolean) => (
    <View style={[styles.row, pressed && styles.pressed]}>
      {start}
      <View style={styles.text}>
        <Text role="body" color={titleColor} tabular={tabular}>
          {title}
        </Text>
        {subtitle ? (
          <Text role="footnote" color="text2" tabular={tabular}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {end}
      {showChevron ? <Icon name="chevronRight" size={16} color={colors.tertiaryLabel} weight={2.25} /> : null}
    </View>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={accessibilityLabel ?? (subtitle ? `${title}. ${subtitle}` : title)}>
        {content(false)}
      </View>
    );
  }
  return (
    <Pressable
      onPress={() => {
        haptics.tick();
        onPress();
      }}
      disabled={disabled}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled, ...accessibilityState }}
      style={disabled ? styles.disabled : undefined}>
      {({ pressed }) => content(pressed)}
    </Pressable>
  );
}

/** The tinted checkmark iOS puts on the chosen row of a list (the current site or Circle). */
export function Checkmark({ on }: { on: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return <View style={styles.check}>{on ? <Icon name="checkmark" size={20} color={colors.accentInk} weight={2.4} /> : null}</View>;
}

const useStyles = makeStyles(({ colors }) => ({
  section: { gap: space.s2 },
  group: {
    backgroundColor: colors.secondaryGroupedBackground,
    borderRadius: radius.group,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  onSheet: { backgroundColor: colors.tertiaryGroupedBackground },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator },
  row: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s3,
    paddingHorizontal: space.s4,
    paddingVertical: space.s2 + 2,
  },
  pressed: { backgroundColor: colors.highlight },
  disabled: { opacity: 0.5 },
  text: { flex: 1, gap: 1 },
  footer: { paddingHorizontal: space.s4 },
  check: { width: 20, alignItems: 'center' },
}));
