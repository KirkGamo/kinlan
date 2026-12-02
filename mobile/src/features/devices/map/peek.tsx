import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Pressable, View, type HostInstance } from 'react-native';
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown, useReducedMotion } from 'react-native-reanimated';

import type { Device } from '@/api/overview';
import { Button, Icon, StatusChip, Text } from '@/components/ui';
import { ago } from '@/features/overview/model';
import { makeStyles, motion, radius, size, space, touch, useTheme } from '@/theme';

import { DEVICE_ICONS } from '../icons';
import { chip, ownerName } from '../model';
import { deviceLink, PROBLEMS, problemsOf } from './status';

/**
 * The peek card: a device tapped on the full-screen map, in a panel over the bottom of the map
 * (not the full sheet). Its name, whose it is, its status and last ping, with Ping (owners and
 * admins, while the agent is online) and Open (the full device sheet). It springs up, or fades in
 * under Reduce Motion, and the screen reader moves to it as it opens.
 */
export function PeekCard({
  device: d,
  now,
  stale,
  canManage,
  pinging,
  pingError,
  onPing,
  onOpen,
  onClose,
  bottomInset,
}: {
  device: Device;
  now: number;
  stale: boolean;
  canManage: boolean;
  /** This device's ping test is running. */
  pinging: boolean;
  pingError: string | null;
  onPing: () => void;
  onOpen: () => void;
  onClose: () => void;
  bottomInset: number;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const reduce = useReducedMotion();
  const title = useRef<HostInstance>(null);
  useEffect(() => {
    // After the panel has arrived, so the screen reader reads it from the top.
    const t = setTimeout(() => {
      if (title.current) AccessibilityInfo.sendAccessibilityEvent(title.current, 'focus');
    }, motion.small);
    return () => clearTimeout(t);
  }, [d.id]);

  const st = chip(d, stale);
  const problem = problemsOf(d)[0];
  const link = deviceLink(d, now, stale);
  const owner = ownerName(d) ?? 'Nobody has said whose yet';
  const last = pinging
    ? 'Measuring…'
    : link.measured && d.last_ping
      ? `Last ping ${link.text}, ${ago(d.last_ping.ts, now)}`
      : 'Not pinged lately';
  const why = !canManage
    ? 'Only an owner or admin can ping.'
    : stale
      ? 'Ping tests run from the agent, which is offline right now.'
      : !d.ip
        ? 'No IP address to ping yet.'
        : null;

  return (
    <Animated.View
      entering={reduce ? FadeIn.duration(motion.reducedFade) : SlideInDown.springify().damping(20).stiffness(220)}
      exiting={reduce ? FadeOut.duration(motion.reducedFade) : SlideOutDown.duration(motion.small)}
      style={[styles.card, { marginBottom: bottomInset + space.s3 }]}
      accessibilityLabel={`${d.display_name}, device card`}>
      <View style={styles.head}>
        <View style={styles.well}>
          <Icon name={DEVICE_ICONS[d.device_type]} size={22} color={colors.text} />
        </View>
        <View ref={title} style={styles.titles} accessible accessibilityRole="header" accessibilityLabel={`${d.display_name}, ${owner}`}>
          <Text role="headline" numberOfLines={2}>
            {d.display_name}
          </Text>
          <Text role="footnote" color="text2" numberOfLines={1}>
            {owner}
          </Text>
        </View>
        <Pressable
          onPress={onClose}
          hitSlop={(touch.min - 32) / 2}
          accessibilityRole="button"
          accessibilityLabel="Close the device card"
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
          <Icon name="xmark" size={16} color={colors.text2} weight={2.5} />
        </Pressable>
      </View>
      <View style={styles.meta}>
        <StatusChip tone={st.tone} label={st.label} />
        {problem && problem !== 'new' ? <StatusChip tone={PROBLEMS[problem].tone === 'red' ? 'down' : 'new'} label={PROBLEMS[problem].word} /> : null}
        <View style={styles.last} accessibilityLiveRegion="polite">
          <Text role="footnote" color={link.measured || pinging ? 'text' : 'text2'} tabular>
            {last}
          </Text>
        </View>
      </View>
      {pingError ? (
        <Text role="footnote" color="red" accessibilityRole="alert">
          {pingError}
        </Text>
      ) : null}
      <View style={styles.actions}>
        {canManage ? (
          <View style={styles.action}>
            <Button
              label={pinging ? 'Pinging…' : 'Ping'}
              variant="tinted"
              onPress={onPing}
              loading={pinging}
              disabled={!!why}
              accessibilityHint={why ?? 'Sends 5 pings from the agent'}
            />
          </View>
        ) : null}
        <View style={styles.action}>
          <Button label="Open" onPress={onOpen} accessibilityHint="Shows the full device sheet" />
        </View>
      </View>
      {why ? (
        <Text role="footnote" color="text2">
          {why}
        </Text>
      ) : null}
    </Animated.View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  // The parent centres it and keeps the side margins.
  card: {
    padding: space.card,
    gap: space.s3,
    borderRadius: radius.card,
    backgroundColor: colors.secondaryGroupedBackground,
    maxWidth: 560,
    width: '100%',
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.s3 },
  well: {
    width: size.well,
    height: size.well,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.tertiaryGroupedBackground,
  },
  titles: { flex: 1, gap: 2 },
  close: {
    width: 32,
    height: 32,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.raised,
  },
  pressed: { opacity: 0.7 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s2 },
  last: { flexShrink: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s3 },
  action: { flexGrow: 1, flexBasis: 140 },
}));
