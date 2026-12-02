import { Children, createContext, isValidElement, useContext, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { haptics } from '@/haptics';
import { makeStyles, radius, size, space, touch, useTheme } from '@/theme';

import { Icon, type IconName } from './icons';
import { Text } from './text';

/** Whether a row is the first in its group (no separator above it). */
const FirstRow = createContext(true);

/**
 * An inset grouped section (iOS): a header in footnote and the secondary colour, rows on the
 * grouped surface with 10-pt corners, and an optional footer note under it. Rows inside get their
 * hairline separators automatically.
 */
export function GroupedSection({
  header,
  footer,
  children,
  style,
}: {
  header?: string;
  footer?: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={[styles.section, style]}>
      {header ? (
        <Text role="footnote" color="text2" accessibilityRole="header">
          {header}
        </Text>
      ) : null}
      <View style={styles.group}>
        {rows.map((row, i) => (
          <FirstRow.Provider key={row.key ?? i} value={i === 0}>
            {row}
          </FirstRow.Provider>
        ))}
      </View>
      {footer ? (
        <Text role="footnote" color="text2">
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

export type RowProps = {
  title: string;
  subtitle?: string;
  /** A short value on the right, in the secondary colour (iOS Settings). */
  value?: string;
  /** Anything else on the right: a status chip, a switch. Sits before the chevron. */
  end?: ReactNode;
  /** A glyph in a 29-pt tile at the start. */
  icon?: IconName;
  /** The tile's fill; the glyph is white on it. Without one, the glyph is tinted on a grey fill. */
  tile?: string;
  /** Show the disclosure chevron: the row opens something. On by default when it can be pressed. */
  chevron?: boolean;
  /** Red title, no chevron: sign out, remove, leave. */
  destructive?: boolean;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
};

/**
 * A grouped row: icon tile, title, subtitle, value, chevron; pressed state; a hairline separator
 * inset to the text. 44 pt tall at least (48 dp on Android), and it grows with its text.
 */
export function Row({
  title,
  subtitle,
  value,
  end,
  icon,
  tile,
  chevron,
  destructive,
  onPress,
  disabled,
  accessibilityLabel,
  accessibilityHint,
}: RowProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const first = useContext(FirstRow);
  const showChevron = chevron ?? (!!onPress && !destructive);
  const inset = space.s4 + (icon ? size.tileIcon + space.s3 : 0);
  const content = (pressed: boolean) => (
    <View style={[styles.row, pressed && styles.pressed]}>
      {icon ? (
        <View style={[styles.tile, { backgroundColor: tile ?? colors.raised }]}>
          <Icon name={icon} size={19} color={tile ? colors.onTile : colors.accentInk} weight={1.75} />
        </View>
      ) : null}
      <View style={styles.text}>
        <Text role="body" color={destructive ? 'red' : 'text'}>
          {title}
        </Text>
        {subtitle ? (
          <Text role="footnote" color="text2">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text role="body" color="text2" tabular numberOfLines={1}>
          {value}
        </Text>
      ) : null}
      {end}
      {showChevron ? <Icon name="chevronRight" size={16} color={colors.tertiaryLabel} weight={2.25} /> : null}
      {first ? null : <View style={[styles.separator, { left: inset }]} />}
    </View>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={accessibilityLabel}>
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
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      style={disabled ? styles.disabled : undefined}>
      {({ pressed }) => content(pressed)}
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  section: { gap: space.s2 - 2, paddingTop: space.s2 },
  group: {
    backgroundColor: colors.secondaryGroupedBackground,
    borderRadius: radius.group,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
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
  tile: {
    width: size.tileIcon,
    height: size.tileIcon,
    borderRadius: radius.tile,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, gap: 1 },
  separator: {
    position: 'absolute',
    top: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.separator,
  },
}));
