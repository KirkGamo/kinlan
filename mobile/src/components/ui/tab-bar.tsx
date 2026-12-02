import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { haptics } from '@/haptics';
import { makeStyles, motion, radius, size, space, touch, useTheme } from '@/theme';

import { BlurBar } from './blur-bar';
import { Icon, type IconName } from './icons';
import { TabBarInsetContext } from './large-title-screen';
import { Text } from './text';

type TabSpec = { name: string; label: string; icon: IconName };

/** The four destinations, in order. */
const TABS: TabSpec[] = [
  { name: 'index', label: 'Overview', icon: 'house' },
  { name: 'devices', label: 'Devices', icon: 'devices' },
  { name: 'alerts', label: 'Alerts', icon: 'bell' },
  { name: 'settings', label: 'Settings', icon: 'gear' },
];

/** The capsule's inner margin: the active pill sits this far in from its edges. */
const INSET = (size.tabBar - size.tabPill) / 2;
/** From this text size up, the labels go and the icons stay (screen readers still read them). */
const LARGE_TEXT = 1.3;
/** How far the bar drops while it hides for the keyboard. */
const DROP = size.tabBar / 2;

/**
 * The tab layout for Android and the web (DESIGN.md "Tab bar"): one JS tabs navigator with
 * KinLAN's own floating bar, so both platforms look and behave the same. Screens draw under the
 * bar and get its whole footprint (capsule, gap and safe area) through TabBarInsetContext, so
 * their last rows scroll clear of it.
 */
export function TabsShell({ badges }: { badges?: Partial<Record<string, number>> }) {
  const insets = useSafeAreaInsets();
  return (
    <TabBarInsetContext.Provider value={size.tabBar + size.tabBarGap + insets.bottom}>
      <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <TabBar {...props} badges={badges} />}>
        {TABS.map((t) => (
          <Tabs.Screen key={t.name} name={t.name} options={{ title: t.label }} />
        ))}
      </Tabs>
    </TabBarInsetContext.Provider>
  );
}

/** True while the software keyboard is up (Android, iOS; the web has no events, so never). */
function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hide = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const subs = [Keyboard.addListener(show, () => setOpen(true)), Keyboard.addListener(hide, () => setOpen(false))];
    return () => subs.forEach((s) => s.remove());
  }, []);
  return open;
}

/**
 * A floating capsule: blurred material (a near-opaque solid on Android) with a hairline all round
 * and one soft shadow, 16 pt from the sides and 12 pt above the safe area. Icon and label per
 * tab; a tinted pill springs to the active one (a cross-fade under Reduce Motion). A repeat tap on
 * the active tab reaches the screen as `tabPress` (scroll to the top, then clear a filter);
 * changing tab ticks. The bar steps aside while the keyboard is up.
 */
export function TabBar({ state, emitter, navigateToTab, badges }: BottomTabBarProps & { badges?: Partial<Record<string, number>> }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const reduce = useReducedMotion();
  const keyboard = useKeyboardOpen();
  const labels = fontScale < LARGE_TEXT;

  // The pill: placed at the first measurement, then springs (or cross-fades) between tabs.
  const [width, setWidth] = useState(0);
  const tab = width > 0 ? (width - INSET * 2) / state.routes.length : 0;
  const x = useSharedValue(0);
  const fade = useSharedValue(1);
  const last = useRef<{ index: number; tab: number } | null>(null);
  useEffect(() => {
    const to = state.index * tab;
    const prev = last.current;
    last.current = tab > 0 ? { index: state.index, tab } : null;
    if (!prev || prev.tab !== tab) {
      x.set(to);
    } else if (prev.index === state.index) {
      return;
    } else if (reduce) {
      const half = motion.reducedFade / 2;
      fade.set(withSequence(withTiming(0, { duration: half }), withTiming(1, { duration: half })));
      x.set(withDelay(half, withTiming(to, { duration: 0 })));
    } else {
      x.set(withSpring(to, motion.spring.snappy));
    }
  }, [state.index, tab, reduce, x, fade]);
  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }], opacity: fade.get() }));

  // Out of the way while typing: it slides down and fades (a plain fade under Reduce Motion).
  const shown = useSharedValue(1);
  useEffect(() => {
    shown.set(withTiming(keyboard ? 0 : 1, { duration: reduce ? motion.reducedFade : motion.small, easing: motion.easing.standard }));
  }, [keyboard, reduce, shown]);
  const float = useAnimatedStyle(() => ({
    opacity: shown.get(),
    transform: [{ translateY: reduce ? 0 : (1 - shown.get()) * DROP }],
  }));

  return (
    <Animated.View
      style={[styles.float, { bottom: insets.bottom + size.tabBarGap }, float]}
      pointerEvents={keyboard ? 'none' : 'box-none'}
      importantForAccessibility={keyboard ? 'no-hide-descendants' : 'auto'}
      aria-hidden={keyboard}>
      <BlurBar style={styles.capsule}>
        <View style={styles.row} role="tablist" onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
          {tab > 0 ? <Animated.View style={[styles.pill, { width: tab }, pill]} pointerEvents="none" /> : null}
          {state.routes.map((route, i) => {
            const spec = TABS.find((t) => t.name === route.name);
            if (!spec) return null;
            const focused = state.index === i;
            const badge = badges?.[route.name] ?? 0;
            const color = focused ? colors.accentInk : colors.text2;
            const onPress = () => {
              const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (focused || event.defaultPrevented) return;
              haptics.tick();
              navigateToTab(route.key);
            };
            return (
              <Pressable
                key={route.key}
                onPress={onPress}
                onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
                role="tab"
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                aria-selected={focused}
                accessibilityLabel={badge ? `${spec.label}, ${badge} open` : spec.label}
                style={({ pressed }) => [styles.tab, pressed && styles.pressed]}>
                <View>
                  <Icon name={spec.icon} variant={focused ? 'fill' : 'outline'} size={labels ? 24 : 28} color={color} weight={1.6} />
                  {badge ? (
                    <View style={styles.badge}>
                      <Text role="caption2" color="onRed" tabular strong>
                        {badge > 99 ? '99+' : String(badge)}
                      </Text>
                    </View>
                  ) : null}
                </View>
                {labels ? (
                  <Text role="caption2" color={focused ? 'accentInk' : 'text2'} strong={focused} numberOfLines={1}>
                    {spec.label}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </BlurBar>
    </Animated.View>
  );
}

const useStyles = makeStyles(({ colors, dark }) => ({
  // The shadow lives on an outer layer: the material clips to the capsule and would cut it off.
  float: {
    position: 'absolute',
    left: space.gutter,
    right: space.gutter,
    height: size.tabBar,
    borderRadius: size.tabBar / 2,
    borderCurve: 'continuous',
    // The tab bar's one soft shadow (DESIGN.md "Elevation and depth"); deeper in dark to read on black.
    boxShadow: dark ? '0 4px 14px rgba(0, 0, 0, 0.5)' : '0 4px 14px rgba(0, 0, 0, 0.12)',
  },
  capsule: {
    flex: 1,
    borderRadius: size.tabBar / 2,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.separator,
  },
  row: { flex: 1, flexDirection: 'row', paddingHorizontal: INSET },
  pill: {
    position: 'absolute',
    top: INSET,
    left: INSET,
    height: size.tabPill,
    borderRadius: size.tabPill / 2,
    borderCurve: 'continuous',
    backgroundColor: colors.accentFill,
  },
  tab: { flex: 1, minWidth: touch.min, minHeight: touch.min, alignItems: 'center', justifyContent: 'center', gap: 2 },
  pressed: { opacity: 0.6 },
  badge: {
    position: 'absolute',
    top: -3,
    left: 15,
    minWidth: 18,
    height: 18,
    borderRadius: radius.pill,
    paddingHorizontal: 5,
    backgroundColor: colors.red,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.secondaryGroupedBackground,
  },
}));
