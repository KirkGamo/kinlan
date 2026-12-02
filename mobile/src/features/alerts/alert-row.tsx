import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown, useReducedMotion } from 'react-native-reanimated';

import type { Alert } from '@/api/alerts';
import { Card, Icon, StatusChip, Text, type ChipTone, type IconName } from '@/components/ui';
import { Separator, textInset } from '@/features/settings/inset-list';
import { makeStyles, motion, radius, size, space, touch, useTheme, type ColorToken } from '@/theme';

import { severity } from './model';

const TONE: Record<ChipTone, { icon: IconName; color: ColorToken; tint: 'green' | 'orange' | 'red' | 'neutral' }> = {
  ok: { icon: 'checkmark', color: 'green', tint: 'green' },
  new: { icon: 'dot', color: 'orange', tint: 'orange' },
  down: { icon: 'warning', color: 'red', tint: 'red' },
  neutral: { icon: 'bell', color: 'text2', tint: 'neutral' },
};

/** The select-mode check circle. */
const CHECK = 24;

/**
 * One alert in a day's group: a status tile, the title with its time, the body on one line, and
 * the severity in its colour and word. Open alerts carry the yellow unread dot.
 */
export function AlertRow({
  a,
  time,
  unread,
  ended,
  repeat,
  expanded,
  nested,
  selection,
  onOpen,
  onAck,
  onMenu,
  action,
}: {
  a: Alert;
  time: string;
  unread?: boolean;
  ended?: string;
  /** A collapsed group of repeats: "4 times today". Tapping the row then expands it. */
  repeat?: string;
  expanded?: boolean;
  /** One of an expanded group's repeats, drawn indented under it. */
  nested?: boolean;
  /** Select mode: a check circle leads the row and tapping it toggles. */
  selection?: { selected: boolean; disabled?: boolean };
  onOpen: () => void;
  /** Adds an Acknowledge action for TalkBack, matching the swipe and the button. */
  onAck?: () => void;
  /** The alert's menu (mute this kind): the ••• button, a long press, or TalkBack's "More options". */
  onMenu?: () => void;
  /** One small action under the text: Acknowledge or Review. */
  action?: { label: string; hint: string; onPress: () => void };
}) {
  const styles = useStyles();
  const { colors, tints } = useTheme();
  const sev = severity(a);
  const tone = TONE[sev.tone];
  const selecting = !!selection;
  const status = [sev.label, repeat, ended].filter(Boolean).join(' · ');
  const a11yActions = [
    { name: 'activate' },
    ...(onAck && !selecting ? [{ name: 'acknowledge', label: 'Acknowledge' }] : []),
    ...(onMenu && !selecting ? [{ name: 'menu', label: 'More options' }] : []),
  ];
  const showActions = !selecting && (action || onMenu);
  return (
    <View style={styles.row}>
      <Pressable
        onPress={onOpen}
        onLongPress={selecting ? undefined : onMenu}
        disabled={selection?.disabled}
        accessibilityRole={selecting ? 'checkbox' : 'button'}
        accessibilityLabel={`${unread ? 'Unread. ' : ''}${sev.label}: ${a.title}. ${a.body} ${time}.${repeat ? ` ${repeat}.` : ''}${ended ? ` ${ended}` : ''}`}
        accessibilityHint={
          selection?.disabled
            ? 'Device alerts are resolved by reviewing the device'
            : repeat && !selecting
              ? expanded
                ? 'Hides the repeats'
                : 'Shows each time it happened'
              : undefined
        }
        accessibilityState={selecting ? { selected: selection.selected, checked: selection.selected, disabled: selection.disabled } : repeat ? { expanded } : undefined}
        accessibilityActions={a11yActions.length > 1 ? a11yActions : undefined}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'acknowledge') onAck?.();
          else if (e.nativeEvent.actionName === 'menu') onMenu?.();
          else onOpen();
        }}
        style={({ pressed }) => [styles.main, nested && styles.nested, pressed && styles.pressed, selection?.disabled && styles.disabled]}>
        {selection ? (
          <View style={[styles.check, selection.selected && styles.checkOn]}>
            {selection.selected ? <Icon name="checkmark" size={15} color={colors.onYellow} weight={2.6} /> : null}
          </View>
        ) : null}
        <View style={[styles.tile, { backgroundColor: tints[tone.tint] }]}>
          <Icon name={tone.icon} size={17} color={colors[tone.color]} weight={2.25} />
        </View>
        <View style={styles.text}>
          <View style={styles.titleLine}>
            <Text role="headline" numberOfLines={2} shrink>
              {a.title}
            </Text>
            <View style={styles.time}>
              {unread ? <View style={styles.dot} /> : null}
              <Text role="footnote" color="text2" tabular numberOfLines={1}>
                {time}
              </Text>
            </View>
          </View>
          <Text role="subheadline" color="text2" numberOfLines={1}>
            {a.body}
          </Text>
          <View style={styles.statusLine}>
            <Text role="footnote" color={tone.color} strong shrink>
              {status}
            </Text>
            {repeat ? <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={13} color={colors.text2} weight={2.4} /> : null}
          </View>
        </View>
      </Pressable>
      {showActions ? (
        <View style={styles.actions}>
          {action ? (
            <Pressable
              onPress={action.onPress}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              accessibilityHint={action.hint}
              style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}>
              <Text role="subheadline" color="tint" strong>
                {action.label}
              </Text>
            </Pressable>
          ) : (
            <View />
          )}
          {onMenu ? (
            <Pressable
              onPress={onMenu}
              accessibilityRole="button"
              accessibilityLabel="More options"
              accessibilityHint="Mute or turn off notifications for this kind of alert"
              style={({ pressed }) => [styles.more, pressed && styles.actionPressed]}>
              <Icon name="ellipsis" size={20} color={colors.text2} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <Separator inset={textInset(size.tileIcon) + (selecting ? CHECK + space.s3 : 0) + (nested ? space.s6 : 0)} />
    </View>
  );
}

/** "Acknowledge (N)" floating over the bottom of the list in select mode. */
export function SelectBar({ count, skipped, onAck }: { count: number; skipped: boolean; onAck: () => void }) {
  const styles = useStyles();
  return (
    <View style={styles.undo} accessibilityLiveRegion="polite">
      <View style={styles.undoText}>
        <Text role="subheadline" color="systemBackground" strong>
          {count ? `${count} selected` : 'Select alerts'}
        </Text>
        {skipped ? (
          <Text role="footnote" color="systemBackground" numberOfLines={2}>
            Device alerts stay open until you review the device.
          </Text>
        ) : null}
      </View>
      <Pressable
        onPress={onAck}
        disabled={!count}
        accessibilityRole="button"
        accessibilityLabel={`Acknowledge ${count} ${count === 1 ? 'alert' : 'alerts'}`}
        accessibilityState={{ disabled: !count }}
        hitSlop={6}
        style={({ pressed }) => [styles.undoButton, pressed && styles.actionPressed, !count && styles.disabled]}>
        <Text role="headline" color="onYellow" tabular>
          {`Acknowledge (${count})`}
        </Text>
      </Pressable>
    </View>
  );
}

/** "Alert acknowledged · Undo", floating over the bottom of the list for five seconds. */
export function UndoBar({ title, onUndo }: { title: string; onUndo: () => void }) {
  const styles = useStyles();
  const reduce = useReducedMotion();
  return (
    <Animated.View
      entering={reduce ? FadeIn.duration(motion.reducedFade) : SlideInDown.springify().damping(20).stiffness(220)}
      exiting={reduce ? FadeOut.duration(motion.reducedFade) : SlideOutDown.duration(motion.small)}
      style={styles.undo}
      accessibilityLiveRegion="polite">
      <View style={styles.undoText}>
        <Text role="subheadline" color="systemBackground" strong>
          Acknowledged
        </Text>
        <Text role="footnote" color="systemBackground" numberOfLines={1}>
          {title}
        </Text>
      </View>
      <Pressable
        onPress={onUndo}
        accessibilityRole="button"
        accessibilityLabel="Undo"
        accessibilityHint="Puts the alert back in the open list"
        hitSlop={6}
        style={({ pressed }) => [styles.undoButton, pressed && styles.actionPressed]}>
        <Text role="headline" color="onYellow">
          Undo
        </Text>
      </Pressable>
    </Animated.View>
  );
}

/** An empty or all-clear list: a quiet glyph, a word, and a sentence. */
export function AlertsEmpty({ chip, children }: { chip?: { tone: ChipTone; label: string }; children: ReactNode }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Card style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Icon name="bell" size={28} color={colors.text2} />
      </View>
      {chip ? <StatusChip tone={chip.tone} label={chip.label} /> : null}
      <Text role="body" color="text2" align="center">
        {children}
      </Text>
    </Card>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  row: { backgroundColor: colors.secondaryGroupedBackground },
  main: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.s3,
    paddingHorizontal: space.s4,
    paddingVertical: space.s3,
  },
  pressed: { backgroundColor: colors.highlight },
  tile: {
    width: size.tileIcon,
    height: size.tileIcon,
    borderRadius: radius.tile,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  text: { flex: 1, gap: 2 },
  titleLine: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.s2 },
  time: { flexDirection: 'row', alignItems: 'center', gap: space.s1 + 2, paddingTop: 2 },
  dot: { width: 9, height: 9, borderRadius: radius.pill, backgroundColor: colors.yellow },
  nested: { paddingLeft: space.s4 + space.s6 },
  disabled: { opacity: 0.5 },
  check: {
    width: CHECK,
    height: CHECK,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: colors.tertiaryLabel,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: (size.tileIcon - CHECK) / 2 + 1,
  },
  // Selection is yellow: a fill with black on it (DESIGN.md "Brand").
  checkOn: { backgroundColor: colors.yellow, borderColor: colors.yellow },
  statusLine: { flexDirection: 'row', alignItems: 'center', gap: space.s1 },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: -space.s3,
    paddingLeft: textInset(size.tileIcon) - space.s2,
    paddingRight: space.s1,
  },
  action: {
    minHeight: touch.min,
    justifyContent: 'center',
    paddingHorizontal: space.s2,
  },
  more: { minWidth: touch.min, minHeight: touch.min, alignItems: 'center', justifyContent: 'center' },
  actionPressed: { opacity: 0.6 },
  undo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s3,
    minHeight: touch.min + space.s2,
    paddingLeft: space.s4,
    paddingRight: space.s2,
    borderRadius: radius.card,
    borderCurve: 'continuous',
    backgroundColor: colors.label,
  },
  undoText: { flex: 1, paddingVertical: space.s2 },
  // Yellow as a fill with black on it, so it reads on the dark bar (light) and the white one (dark).
  undoButton: {
    minHeight: touch.min - space.s3,
    minWidth: touch.min + space.s4,
    paddingHorizontal: space.s4,
    borderRadius: radius.inner,
    borderCurve: 'continuous',
    backgroundColor: colors.yellow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: { alignItems: 'center', gap: space.s3, paddingVertical: space.s6 },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: radius.pill,
    backgroundColor: colors.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
