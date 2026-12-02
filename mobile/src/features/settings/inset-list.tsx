import { Children, createContext, isValidElement, useContext, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, Text } from '@/components/ui';
import { haptics } from '@/haptics';
import { makeStyles, radius, space, touch, useTheme } from '@/theme';

/**
 * An inset grouped list whose rows can start with anything (an avatar, a step number, a status
 * tile), not only the icon tile `Row` takes. Same look as `GroupedSection`: a footnote header, rows
 * on the grouped surface with 10-pt corners, hairlines inset to the text, an optional footer.
 */
const FirstRow = createContext(true);

/** For a group drawn row by row (a virtualized list): marks whether this row is the first. */
export const FirstRowProvider = FirstRow.Provider;

/** True for the first row of a group: it draws no separator above itself. */
export function useFirstRow() {
  return useContext(FirstRow);
}

export function InsetGroup({
  header,
  info,
  footer,
  inSheet,
  children,
}: {
  header?: string;
  /** An InfoButton beside the header, holding what a long footer used to say. */
  info?: ReactNode;
  footer?: string;
  /** On a sheet (itself the grouped surface), the rows sit one step darker or lighter. */
  inSheet?: boolean;
  children: ReactNode;
}) {
  const styles = useStyles();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.section}>
      {header ? (
        <View style={[styles.pad, info ? styles.headerRow : null]}>
          <Text role="footnote" color="text2" accessibilityRole="header">
            {header}
          </Text>
          {info}
        </View>
      ) : null}
      <View style={[styles.group, inSheet && styles.groupInSheet]}>
        {rows.map((row, i) => (
          <FirstRow.Provider key={row.key ?? i} value={i === 0}>
            {row}
          </FirstRow.Provider>
        ))}
      </View>
      {footer ? (
        <View style={styles.pad}>
          <Text role="footnote" color="text2">
            {footer}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** The hairline above a row, inset by `inset` from the row's left edge. */
export function Separator({ inset }: { inset: number }) {
  const styles = useStyles();
  if (useFirstRow()) return null;
  return <View style={[styles.separator, { left: inset }]} />;
}

/** How far a row's text starts from its left edge when it leads with something `lead` wide. */
export function textInset(lead: number) {
  return space.s4 + (lead > 0 ? lead + space.s3 : 0);
}

export type ListRowProps = {
  title: string;
  subtitle?: string;
  /** What leads the row: an avatar, a number, a tile. Give its width as `leadWidth`. */
  lead?: ReactNode;
  leadWidth?: number;
  value?: string;
  end?: ReactNode;
  chevron?: boolean;
  /** Red title (sign out, leave, delete), no chevron. */
  destructive?: boolean;
  /** Tinted title (an action inside a list: Invite a member, Add a site). */
  tinted?: boolean;
  /** A glyph before a tinted title. */
  actionIcon?: 'plus';
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
};

/** A grouped row with a free-form start; otherwise the same as `Row`. */
export function ListRow({
  title,
  subtitle,
  lead,
  leadWidth = 0,
  value,
  end,
  chevron,
  destructive,
  tinted,
  actionIcon,
  onPress,
  disabled,
  accessibilityLabel,
  accessibilityHint,
}: ListRowProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const showChevron = chevron ?? (!!onPress && !destructive && !tinted);
  const inset = textInset(lead ? leadWidth : actionIcon ? 22 : 0);
  const content = (pressed: boolean) => (
    <View style={[styles.row, pressed && styles.pressed]}>
      {lead}
      {actionIcon ? <Icon name={actionIcon} size={22} color={colors.tint} weight={2} /> : null}
      <View style={styles.text}>
        <Text role="body" color={destructive ? 'red' : tinted ? 'tint' : 'text'}>
          {title}
        </Text>
        {subtitle ? (
          <Text role="footnote" color="text2">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text role="body" color="text2" numberOfLines={1} shrink>
          {value}
        </Text>
      ) : null}
      {end}
      {showChevron ? <Icon name="chevronRight" size={16} color={colors.tertiaryLabel} weight={2.25} /> : null}
      <Separator inset={inset} />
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
  pad: { paddingHorizontal: space.s4 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: space.s2 },
  group: {
    backgroundColor: colors.secondaryGroupedBackground,
    borderRadius: radius.group,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  groupInSheet: { backgroundColor: colors.tertiaryGroupedBackground },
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
  separator: {
    position: 'absolute',
    top: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.separator,
  },
}));
