import { useRef, type ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

import type { Device, Member } from '@/api/overview';
import { useUpdateDevice } from '@/api/devices';
import { Button, Icon, StatusChip, Text, type IconName } from '@/components/ui';
import { Avatar } from '@/features/account/avatar';
import { haptics } from '@/haptics';
import { makeStyles, radius, space, touch, useTheme } from '@/theme';

import { DeviceIcon } from './icons';
import { chip, facts, lastSeenLine, rowLine } from './model';

/** The device tile: a little larger than a Settings tile, since devices are the content here. */
const TILE = 34;
/** Each swipe action's width. */
const ACTION = 84;

/**
 * An inset group of rows (iOS): rows on the grouped surface with 10-pt corners. Rows draw their
 * own hairline, inset to the text, so the group stays a plain container. `inSheet` puts it one
 * step up (tertiary), for a group inside a sheet, which is already the grouped surface.
 */
export function InsetGroup({ children, inSheet }: { children: ReactNode; inSheet?: boolean }) {
  const styles = useStyles();
  return <View style={[styles.group, inSheet && styles.groupInSheet]}>{children}</View>;
}

/**
 * One row of an inset group in a virtualized list (Devices): the group is drawn cell by cell,
 * with the corners on its first and last rows (as Alerts does).
 */
export function GroupCell({ first, last, children }: { first: boolean; last: boolean; children: ReactNode }) {
  const styles = useStyles();
  return <View style={[styles.group, styles.cell, first && styles.cellFirst, last && styles.cellLast]}>{children}</View>;
}

/** A section header in the iOS shape: footnote, secondary, with an optional count or control on the right. */
export function SectionHeader({ title, end }: { title: string; end?: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.header}>
      <Text role="footnote" color="text2" accessibilityRole="header">
        {title}
      </Text>
      {end}
    </View>
  );
}

/** A person's section header: their initials, name, and how many of theirs are online (hidden when stale). */
export function PersonHeader({ name, items, stale, me }: { name: string; items: Device[]; stale: boolean; me: boolean }) {
  const styles = useStyles();
  const on = items.filter((d) => d.online).length;
  return (
    <View style={styles.person}>
      <Avatar name={name} me={me} size={28} />
      <View style={styles.personText}>
        <Text role="headline" accessibilityRole="header" numberOfLines={1}>
          {name}
        </Text>
      </View>
      <Text role="footnote" color="text2" tabular>
        {stale || !items.length ? `${items.length} ${items.length === 1 ? 'device' : 'devices'}` : `${on} of ${items.length} online`}
      </Text>
    </View>
  );
}

/** The "Needs review" header, with Select / Cancel at its end and Select all while selecting. */
export function ReviewHeader({
  count,
  picking,
  onStart,
  onCancel,
  onAll,
}: {
  count: number;
  picking: Set<string> | null;
  onStart: () => void;
  onCancel: () => void;
  onAll: () => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.header}>
      <Text role="footnote" color="text2" accessibilityRole="header">
        {`Needs review · ${count}`}
      </Text>
      <View style={styles.headerLinks}>
        {picking && picking.size < count ? (
          <Pressable onPress={onAll} accessibilityRole="button" style={({ pressed }) => [styles.link, pressed && styles.dim]}>
            <Text role="subheadline" color="tint">{`Select all ${count}`}</Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={picking ? onCancel : onStart}
          accessibilityRole="button"
          accessibilityLabel={picking ? 'Stop selecting' : 'Select devices to review together'}
          style={({ pressed }) => [styles.link, pressed && styles.dim]}>
          <Text role="subheadline" color="tint" strong>
            {picking ? 'Cancel' : 'Select'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

type RowProps = {
  d: Device;
  stale: boolean;
  /** Whether this is the first row of its group (no hairline above it). */
  first: boolean;
  /** The list isn't grouped by person, so the second line names the owner. */
  withOwner: boolean;
  /** Selecting: whether this row is ticked; undefined when not selecting. */
  picked?: boolean;
  onPress: () => void;
  /** Owners and admins: long-press opens quick actions (`true` opens on Rename). */
  onActions?: (rename: boolean) => void;
  onPing?: () => void;
  /** Owners and admins, not selecting: swipe left for Ping and Trust. */
  swipe?: { siteId: string; members: Member[] };
};

/**
 * A device row: icon tile, name, owner or address line, status chip, chevron. Long-press (or the
 * row's TalkBack actions) opens quick actions; owners and admins can swipe it left for Ping and
 * Trust. While selecting, a round check replaces the tile.
 */
export function DeviceRow(props: RowProps) {
  if (props.swipe && props.picked === undefined) return <SwipeRow {...props} swipe={props.swipe} />;
  return <RowBody {...props} />;
}

function SwipeRow(props: RowProps & { swipe: { siteId: string; members: Member[] } }) {
  const { d, stale, onPing, swipe } = props;
  const styles = useStyles();
  const { colors } = useTheme();
  const update = useUpdateDevice(d.id, swipe.siteId, swipe.members);
  const ref = useRef<SwipeableMethods>(null);
  const canPing = !!d.ip && !stale && !!onPing;
  const actions: { key: string; label: string; icon: IconName; style: object; fg: string; color: 'onYellow' | 'text'; run: () => void }[] = [];
  if (canPing) {
    actions.push({ key: 'ping', label: 'Ping', icon: 'pulse', style: styles.actionPing, fg: colors.label, color: 'text', run: () => onPing() });
  }
  if (!d.trusted) {
    actions.push({
      key: 'trust',
      label: 'Trust',
      icon: 'checkmark',
      style: styles.actionTrust,
      fg: colors.onYellow,
      color: 'onYellow',
      run: () => update.mutate({ trusted: true }, { onSuccess: haptics.confirm, onError: haptics.reject }),
    });
  }
  if (!actions.length) return <RowBody {...props} />;
  return (
    <Swipeable
      ref={ref}
      friction={1.5}
      rightThreshold={ACTION / 2}
      overshootRight={false}
      onSwipeableWillOpen={() => haptics.tick()}
      renderRightActions={() => (
        <View style={[styles.actions, { width: ACTION * actions.length }]}>
          {actions.map((a) => (
            <Pressable
              key={a.key}
              onPress={() => {
                ref.current?.close();
                a.run();
              }}
              accessibilityRole="button"
              accessibilityLabel={`${a.label} ${d.display_name}`}
              style={({ pressed }) => [styles.action, a.style, pressed && styles.dim]}>
              <Icon name={a.icon} size={20} color={a.fg} weight={2} />
              <Text role="footnote" color={a.color} strong>
                {a.label}
              </Text>
            </Pressable>
          ))}
        </View>
      )}>
      <RowBody {...props} />
    </Swipeable>
  );
}

function RowBody({ d, stale, first, withOwner, picked, onPress, onActions, onPing }: RowProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const st = chip(d, stale);
  const canPing = !!d.ip && !stale;
  const live = d.online && !stale;
  const line = d.old ? lastSeenLine(d) : rowLine(d, withOwner);
  return (
    <Pressable
      onPress={onPress}
      onLongPress={
        onActions
          ? () => {
              haptics.longPress();
              onActions(false);
            }
          : undefined
      }
      accessibilityRole={picked === undefined ? 'button' : 'checkbox'}
      accessibilityState={picked === undefined ? undefined : { checked: picked }}
      accessibilityLabel={`${d.display_name}, ${st.label}${d.trusted ? ', trusted' : ''}. ${d.old ? `${lastSeenLine(d)}. ` : ''}${facts(d)}`}
      accessibilityHint={picked === undefined ? 'Opens the device' : undefined}
      // The same quick actions for TalkBack, where long-press and swipes aren't practical.
      accessibilityActions={
        onActions
          ? [
              { name: 'activate' },
              ...(onPing && canPing ? [{ name: 'ping', label: 'Ping test' }] : []),
              { name: 'actions', label: 'Quick actions' },
              { name: 'rename', label: 'Rename' },
            ]
          : undefined
      }
      onAccessibilityAction={(e) => {
        const name = e.nativeEvent.actionName;
        if (name === 'ping') onPing?.();
        else if (name === 'actions') onActions?.(false);
        else if (name === 'rename') onActions?.(true);
        else onPress();
      }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={[styles.rowInner, d.old && styles.older]}>
      {picked === undefined ? (
        <View style={styles.tile}>
          <DeviceIcon type={d.device_type} size={20} color={live ? colors.accentInk : colors.text2} />
        </View>
      ) : (
        <View style={styles.checkSlot}>
          <View style={[styles.check, picked ? styles.checkOn : styles.checkOff]}>
            {picked ? <Icon name="checkmark" size={15} color={colors.onYellow} weight={2.75} /> : null}
          </View>
        </View>
      )}
      <View style={styles.rowText}>
        <Text role="body" numberOfLines={1}>
          {d.display_name}
        </Text>
        <Text role="footnote" color="text2" numberOfLines={1} tabular>
          {line}
        </Text>
      </View>
      <StatusChip tone={st.tone} label={st.label} />
      {picked === undefined ? <Icon name="chevronRight" size={14} color={colors.tertiaryLabel} weight={2.25} /> : null}
      </View>
      {first ? null : <View style={styles.separator} />}
    </Pressable>
  );
}

/**
 * Takes the floating slot while selecting: how many, then two answers for all of them. Both trust
 * them, so they leave Needs review; the second also says they're shared (in the sheet, choosing
 * an owner alone leaves a device new, which in a batch would read as nothing happening).
 */
export function ReviewBar({
  count,
  busy,
  error,
  onTrust,
  onShared,
}: {
  count: number;
  busy: boolean;
  error: string | null;
  onTrust: () => void;
  onShared: () => void;
}) {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  return (
    <View style={[styles.bar, { width: Math.min(width, 560) - 2 * space.gutter }]}>
      <Text role="footnote" color={error ? 'red' : 'text2'} accessibilityLiveRegion="polite" tabular>
        {error ?? (count ? `${count} selected` : 'Tap the devices to review together.')}
      </Text>
      <Button label="Mark as trusted" onPress={onTrust} disabled={!count} loading={busy} />
      <Button label="Trust as shared" variant="tinted" onPress={onShared} disabled={!count || busy} />
    </View>
  );
}

/** Loading, empty and "nothing matches": a glyph in a grey well, one headline, a plain sentence. */
export function EmptyState({ icon, title, body, children }: { icon: IconName; title?: string; body: string; children?: ReactNode }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Icon name={icon} size={28} color={colors.text2} weight={1.75} />
      </View>
      {title ? (
        <Text role="title2" align="center">
          {title}
        </Text>
      ) : null}
      <Text role="callout" color="text2" align="center">
        {body}
      </Text>
      {children ? <View style={styles.emptyAction}>{children}</View> : null}
    </View>
  );
}

/** The agent isn't reporting: a grey Offline chip and why the online states are hidden. */
export function StaleNote() {
  const styles = useStyles();
  return (
    <View style={styles.stale}>
      <StatusChip tone="neutral" label="Offline" />
      {/* flex: 1 lets the sentence wrap beside the chip instead of running off the card (Android). */}
      <View style={styles.staleText}>
        <Text role="footnote" color="text2">
          The agent isn’t reporting, so who’s online may be out of date.
        </Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  group: {
    backgroundColor: colors.secondaryGroupedBackground,
    borderRadius: radius.group,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  groupInSheet: { backgroundColor: colors.tertiaryGroupedBackground },
  header: {
    minHeight: touch.min - 8,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: space.s3,
    paddingHorizontal: space.s4,
    marginTop: space.s4,
    paddingBottom: space.s1,
  },
  headerLinks: { flexDirection: 'row', alignItems: 'center', gap: space.s4 },
  link: { minHeight: touch.min, justifyContent: 'flex-end', paddingBottom: 0 },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s2 + 2,
    paddingHorizontal: space.s4,
    marginTop: space.s5,
    paddingBottom: space.s1,
  },
  personText: { flex: 1 },
  row: {
    minHeight: touch.min + 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s3,
    paddingHorizontal: space.s4,
    paddingVertical: space.s2 + 2,
    backgroundColor: colors.secondaryGroupedBackground,
  },
  rowInner: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.s3 },
  // Older devices: dimmed, and their second line says when they were last seen.
  older: { opacity: 0.6 },
  cell: { borderRadius: 0 },
  cellFirst: { borderTopLeftRadius: radius.group, borderTopRightRadius: radius.group },
  cellLast: { borderBottomLeftRadius: radius.group, borderBottomRightRadius: radius.group },
  pressed: { backgroundColor: colors.highlight },
  dim: { opacity: 0.7 },
  tile: {
    width: TILE,
    height: TILE,
    borderRadius: radius.inner,
    borderCurve: 'continuous',
    backgroundColor: colors.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkSlot: { width: TILE, height: TILE, alignItems: 'center', justifyContent: 'center' },
  check: { width: 24, height: 24, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: colors.yellow },
  checkOff: { borderWidth: 1.5, borderColor: colors.unlitRing },
  rowText: { flex: 1, gap: 1 },
  separator: {
    position: 'absolute',
    top: 0,
    right: 0,
    left: space.s4 + TILE + space.s3,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.separator,
  },
  actions: { flexDirection: 'row' },
  action: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: touch.min },
  actionPing: { backgroundColor: colors.highlight },
  actionTrust: { backgroundColor: colors.yellow },
  bar: {
    gap: space.s2,
    padding: space.s3,
    backgroundColor: colors.secondaryGroupedBackground,
    borderRadius: radius.card,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.opaqueSeparator,
  },
  empty: {
    alignItems: 'center',
    gap: space.s2,
    paddingVertical: space.s8,
    paddingHorizontal: space.s6,
    backgroundColor: colors.secondaryGroupedBackground,
    borderRadius: radius.card,
    borderCurve: 'continuous',
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: radius.pill,
    backgroundColor: colors.raised,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.s1,
  },
  emptyAction: { alignSelf: 'stretch', marginTop: space.s2 },
  stale: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s3,
    padding: space.s3,
    backgroundColor: colors.secondaryGroupedBackground,
    borderRadius: radius.group,
    borderCurve: 'continuous',
  },
  staleText: { flex: 1 },
}));
