import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  FadeIn,
  FadeOut,
  SlideInDown,
  SlideOutDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { haptics } from '@/haptics';
import { makeStyles, motion, radius, space, touch, useTheme } from '@/theme';

import { Icon, type IconName } from './icons';
import { Text } from './text';

/** Sheet heights as a share of the window (iOS): medium about half, large nearly full. */
const DETENT = { medium: 0.5, large: 0.92 } as const;
export type Detent = keyof typeof DETENT;

/** Past this share of the lowest detent's height, or faster than FLING, a drag down closes. */
const CLOSE_AT = 0.3;
const FLING = 1000;

/**
 * A bottom sheet (DESIGN.md "Sheets"): grabber, 12-pt top corners, over a scrim. Closes with the
 * close button, a tap on the scrim, Esc on web, the Android back gesture, or a drag down past 30%
 * or a quick flick (with a tick as it crosses that point).
 *
 * `detents` (iOS): `['medium', 'large']` opens at half height and drags up to nearly full, with
 * springs between them; the body scrolls inside. Without `detents` the sheet fits its content, up
 * to the large height, as before.
 */
export function Sheet({
  open,
  onClose,
  title,
  icon,
  meta,
  detents,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** A glyph from the icon set, drawn in a tile beside the title. */
  icon?: IconName;
  /** A line under the title: usually a status chip and a short fact. */
  meta?: ReactNode;
  /** Heights it can rest at, lowest first. Omit to fit the content. */
  detents?: Detent[];
  children: ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduce = useReducedMotion();
  const stops = detents?.length ? [...detents].sort((a, b) => DETENT[a] - DETENT[b]).map((d) => height * DETENT[d]) : null;
  const large = height * DETENT.large;
  const drag = useSheetDrag(open, onClose, stops);
  // The sheet rides on top of the keyboard, and its body shrinks so the head stays on screen.
  // (Keyboard events, not Reanimated's keyboard hook: that one can't see a Modal's keyboard.)
  const keyboard = useKeyboardHeight(open);
  const lift = { paddingBottom: keyboard };
  // Detents: the sheet is its top detent's height and slides down to rest lower. Fitted: the body
  // scrolls once the sheet reaches the large height (less the head, about 140).
  const frame = stops ? { height: Math.max(stops[stops.length - 1] - keyboard, 200) } : null;
  const bodyStyle = stops ? styles.fill : { maxHeight: Math.max(160, large - keyboard - 140) };
  const entering = reduce ? FadeIn.duration(motion.reducedFade) : SlideInDown.springify().damping(20).stiffness(220);
  const exiting = reduce ? FadeOut.duration(motion.reducedFade) : SlideOutDown.duration(motion.small).easing(motion.easing.accelerate);
  return (
    <Modal visible={open} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      {open ? (
        <GestureHandlerRootView style={styles.root}>
          <View style={[styles.root, lift]}>
            <Animated.View entering={FadeIn.duration(motion.screen)} exiting={FadeOut.duration(motion.small)} style={StyleSheet.absoluteFill}>
              <Animated.View style={[StyleSheet.absoluteFill, drag.scrimStyle]}>
                <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
              </Animated.View>
            </Animated.View>
            <Animated.View
              entering={entering}
              exiting={exiting}
              accessibilityViewIsModal
              onLayout={drag.onLayout}
              style={[styles.sheet, frame, { paddingBottom: space.card + insets.bottom }, drag.sheetStyle]}>
              <GestureDetector gesture={drag.pan}>
                <View style={styles.grab}>
                  <View style={styles.grabber} />
                  <View style={styles.head}>
                    {icon ? (
                      <View style={styles.iconTile}>
                        <Icon name={icon} size={26} color={colors.label} />
                      </View>
                    ) : null}
                    <View style={styles.title}>
                      <Text role="title2" accessibilityRole="header" numberOfLines={2}>
                        {title}
                      </Text>
                      {meta ? <View style={styles.meta}>{meta}</View> : null}
                    </View>
                    <Pressable
                      onPress={onClose}
                      accessibilityRole="button"
                      accessibilityLabel="Close"
                      hitSlop={(touch.min - 30) / 2}
                      style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
                      <Icon name="xmark" size={14} color={colors.text2} weight={2.75} />
                    </Pressable>
                  </View>
                </View>
              </GestureDetector>
              <ScrollView style={bodyStyle} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
                {children}
              </ScrollView>
            </Animated.View>
          </View>
        </GestureHandlerRootView>
      ) : null}
    </Modal>
  );
}

/** The keyboard's height while it's up and this sheet is open; 0 otherwise. */
function useKeyboardHeight(open: boolean): number {
  const [h, setH] = useState(0);
  useEffect(() => {
    if (!open) return;
    const show = Keyboard.addListener('keyboardDidShow', (e) => setH(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setH(0));
    return () => {
      show.remove();
      hide.remove();
      setH(0);
    };
  }, [open]);
  return h;
}

/**
 * The drag. `y` is how far the sheet sits below its full height: 0 at the top detent (or the
 * fitted height), `full - stop` at a lower detent, `full` when gone.
 */
function useSheetDrag(open: boolean, onClose: () => void, stops: number[] | null) {
  const reduce = useReducedMotion();
  const sheetHeight = useSharedValue(400);
  const rest = stops ? stops.map((s) => stops[stops.length - 1] - s) : [0]; // y at each detent
  const lowest = rest[0];
  const y = useSharedValue(lowest);
  const start = useSharedValue(lowest);
  const past = useSharedValue(false);

  useEffect(() => {
    if (open) {
      y.set(lowest);
      past.set(false);
    }
  }, [open, y, past, lowest]);

  const spring = motion.spring.standard;
  const pan = usePanGesture({
    activeOffsetY: [-8, 8],
    failOffsetX: [-24, 24],
    onActivate: () => {
      'worklet';
      start.set(y.get());
    },
    onUpdate: (e) => {
      'worklet';
      const next = start.get() + e.translationY;
      // Above the top detent it resists (rubber band), as on iOS.
      y.set(next < 0 ? next * 0.25 : next);
      const visible = sheetHeight.get() - lowest;
      const now = y.get() - lowest > visible * CLOSE_AT;
      if (now !== past.get()) {
        past.set(now);
        if (now) scheduleOnRN(haptics.tick);
      }
    },
    onDeactivate: (e) => {
      'worklet';
      const visible = sheetHeight.get() - lowest;
      const closing = y.get() - lowest > visible * CLOSE_AT || (e.velocityY > FLING && y.get() >= lowest - 4);
      past.set(false);
      if (closing) {
        y.set(
          withTiming(sheetHeight.get(), { duration: motion.small }, (done) => {
            if (done) scheduleOnRN(onClose);
          }),
        );
        return;
      }
      // The nearest detent, nudged one step by a flick.
      const projected = y.get() + e.velocityY * 0.15;
      let target = rest[0];
      for (const r of rest) if (Math.abs(r - projected) < Math.abs(target - projected)) target = r;
      if (target !== start.get()) scheduleOnRN(haptics.tick);
      y.set(reduce ? withTiming(target, { duration: motion.reducedFade }) : withSpring(target, spring));
    },
  });

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: Math.max(y.get(), -24) }] }));
  const scrimStyle = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(1, Math.max(0, y.get() - lowest) / Math.max(1, sheetHeight.get() - lowest)),
  }));
  const onLayout = (e: { nativeEvent: { layout: { height: number } } }) => {
    sheetHeight.set(e.nativeEvent.layout.height);
  };
  return { pan, sheetStyle, scrimStyle, onLayout };
}

const useStyles = makeStyles(({ colors, scrim }) => ({
  root: { flex: 1, justifyContent: 'flex-end' },
  fill: { flex: 1 },
  grab: { gap: space.s3 },
  scrim: { flex: 1, backgroundColor: scrim },
  sheet: {
    backgroundColor: colors.secondaryGroupedBackground,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderCurve: 'continuous',
    paddingHorizontal: space.card + space.s1,
    paddingTop: space.s2,
    gap: space.s3,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  grabber: { alignSelf: 'center', width: 36, height: 5, borderRadius: 2.5, backgroundColor: colors.tertiaryLabel },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.s3 },
  iconTile: {
    width: 44,
    height: 44,
    borderRadius: radius.button - 2,
    borderCurve: 'continuous',
    backgroundColor: colors.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  meta: { flexDirection: 'row', alignItems: 'center', gap: space.s2, flexWrap: 'wrap', marginTop: space.s1 },
  body: { gap: space.s3 },
  title: { flex: 1, gap: 0 },
  close: {
    width: 30,
    height: 30,
    borderRadius: radius.pill,
    backgroundColor: colors.raised,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  pressed: { opacity: 0.6 },
}));
