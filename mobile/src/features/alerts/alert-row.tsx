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

/**
 * One alert in a day's group: a status tile, the title with its time, the body on one line, and
 * the severity in its colour and word. Open alerts carry the yellow unread dot.
 */
export function AlertRow({
  a,
  time,
  unread,
  ended,
  onOpen,
  onAck,
  action,
}: {
  a: Alert;
  time: string;
  unread?: boolean;
  ended?: string;
  onOpen: () => void;
  /** Adds an Acknowledge action for TalkBack, matching the swipe and the button. */
  onAck?: () => void;
  /** One small action under the text: Acknowledge or Review. */
  action?: { label: string; hint: string; onPress: () => void };
}) {
  const styles = useStyles();
  const { colors, tints } = useTheme();
  const sev = severity(a);
  const tone = TONE[sev.tone];
  return (
    <View style={styles.row}>
      <Pressable
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`${unread ? 'Unread. ' : ''}${sev.label}: ${a.title}. ${a.body} ${time}. ${ended ?? ''}`}
        accessibilityActions={onAck ? [{ name: 'activate' }, { name: 'acknowledge', label: 'Acknowledge' }] : undefined}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'acknowledge') onAck?.();
          else onOpen();
        }}
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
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
          <Text role="footnote" color={tone.color} strong>
            {ended ? `${sev.label} · ${ended}` : sev.label}
          </Text>
        </View>
      </Pressable>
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
      ) : null}
      <Separator inset={textInset(size.tileIcon)} />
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
  action: {
    alignSelf: 'flex-start',
    minHeight: touch.min,
    justifyContent: 'center',
    marginLeft: textInset(size.tileIcon) - space.s2,
    marginTop: -space.s3,
    paddingHorizontal: space.s2,
  },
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
