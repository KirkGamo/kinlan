import { useNavigation } from 'expo-router';
import {
  cloneElement,
  type ComponentRef,
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Platform, View, type RefreshControlProps } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { makeStyles, size, space } from '@/theme';

import { BlurBar, BlurTarget } from './blur-bar';
import { Text } from './text';

/** How much of the screen's bottom the tab bar covers (it floats over content, translucent). */
export const TabBarInsetContext = createContext(0);

/** Scrolled this far down before the floating button collapses. */
const COLLAPSE_AFTER = 24;
/** The large title's height (34/41 plus its padding): past it, the small title takes over. */
const LARGE_TITLE = 41 + space.s2;

export type LargeTitleScreenProps = {
  children: ReactNode;
  /** The screen's name: the large title, and the small title in the nav bar once it scrolls away. */
  title?: string;
  /**
   * Replaces the large title with a custom block (Overview's site name and switcher). It should
   * contain a `largeTitle` text so the shell reads the same on every tab.
   */
  header?: ReactNode;
  /** Buttons on the right of the nav bar; they stay put while the title collapses. */
  actions?: ReactNode;
  scroll?: boolean;
  refreshControl?: ReactElement<RefreshControlProps>;
  /**
   * A floating action button, bottom-right above the tab bar. As a function it learns when to
   * collapse: while scrolling down, so its label doesn't sit over what's being read; scrolling up
   * or reaching the top brings it back.
   */
  fab?: ReactNode | ((collapsed: boolean) => ReactNode);
  /** Tapping the tab again scrolls to the top; tapping it once more at the top calls this. */
  onReselectAtTop?: () => void;
};

/**
 * A tab screen in the iOS shape (DESIGN.md "Layout"): grouped background, a large title that
 * scrolls away under a translucent nav bar, where a centred small title fades in. Safe areas, pull
 * to refresh, and room under the floating tab bar are handled here.
 */
export function LargeTitleScreen({
  children,
  title,
  header,
  actions,
  scroll = true,
  refreshControl,
  fab,
  onReselectAtTop,
}: LargeTitleScreenProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const tabInset = useContext(TabBarInsetContext);
  const ref = useAnimatedRef<Animated.ScrollView>();
  const target = useRef<ComponentRef<typeof View>>(null);
  const y = useSharedValue(0);
  const folded = useSharedValue(false);
  const [collapsed, setCollapsed] = useState(false);

  const atTop = useRef(onReselectAtTop);
  useEffect(() => {
    atTop.current = onReselectAtTop;
  }, [onReselectAtTop]);
  const navigation = useNavigation();
  useEffect(() => {
    // Tabs emit tabPress for a repeat tap too; only the focused tab's repeat counts.
    return navigation.addListener('tabPress' as never, () => {
      if (!navigation.isFocused()) return;
      if (y.get() > 4) ref.current?.scrollTo({ y: 0, animated: true });
      else atTop.current?.();
    });
  }, [navigation, ref, y]);

  const onScroll = useAnimatedScrollHandler((e) => {
    y.set(e.contentOffset.y);
  });

  // The floating button: only a real movement decides; scrolling ends with events at the same
  // offset, which would otherwise read as "not going down" and expand it again at once.
  const hasFab = typeof fab === 'function';
  useAnimatedReaction(
    () => y.get(),
    (next, prev) => {
      if (!hasFab || prev == null) return;
      const moved = next - prev;
      const fold = next <= COLLAPSE_AFTER ? false : moved > 2 ? true : moved < -2 ? false : folded.get();
      if (fold !== folded.get()) {
        folded.set(fold);
        scheduleOnRN(setCollapsed, fold);
      }
    },
  );

  // The bar's material appears as soon as content runs under it; the small title once the large
  // one has gone (iOS). Both follow the finger, so Reduce Motion has nothing to soften.
  const barStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.get(), [0, 8], [0, 1], Extrapolation.CLAMP),
  }));
  const titleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.get(), [LARGE_TITLE - 14, LARGE_TITLE + 2], [0, 1], Extrapolation.CLAMP),
  }));

  const top = insets.top + size.navBar;
  const content = [styles.content, { paddingTop: top, paddingBottom: tabInset + space.section * 3 }];
  const large = header ?? (title ? <Text role="largeTitle" accessibilityRole="header" numberOfLines={2}>{title}</Text> : null);
  const body = (
    <>
      {large ? <View style={styles.large}>{large}</View> : null}
      {children}
    </>
  );
  // Android draws the pull-to-refresh spinner from the very top unless told where the bar ends.
  const refresh = refreshControl && Platform.OS === 'android' ? cloneElement(refreshControl, { progressViewOffset: top }) : refreshControl;

  return (
    <View style={styles.screen}>
      <BlurTarget ref={target} style={styles.fill}>
        {scroll ? (
          <Animated.ScrollView
            ref={ref}
            onScroll={onScroll}
            scrollEventThrottle={16}
            contentContainerStyle={content}
            refreshControl={refresh}>
            {body}
          </Animated.ScrollView>
        ) : (
          <View style={content}>{body}</View>
        )}
      </BlurTarget>
      <View style={[styles.nav, { height: top }]} pointerEvents="box-none">
        <Animated.View style={[styles.fillAbs, barStyle]} pointerEvents="none">
          <BlurBar hairline="bottom" target={Platform.OS === 'android' ? target : undefined} style={styles.fill} />
        </Animated.View>
        <View style={[styles.navRow, { marginTop: insets.top }]} pointerEvents="box-none">
          {title ? (
            <Animated.View style={[styles.smallTitle, titleStyle]} pointerEvents="none" importantForAccessibility="no-hide-descendants">
              <Text role="headline" numberOfLines={1} accessibilityRole="none">
                {title}
              </Text>
            </Animated.View>
          ) : null}
          {actions ? <View style={styles.actions}>{actions}</View> : null}
        </View>
      </View>
      {fab ? <View style={[styles.fab, { bottom: space.gutter + tabInset }]}>{typeof fab === 'function' ? fab(collapsed) : fab}</View> : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.groupedBackground },
  fill: { flex: 1 },
  fillAbs: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  content: { paddingHorizontal: space.gutter, gap: space.s3 },
  large: { paddingBottom: space.s1 },
  nav: { position: 'absolute', top: 0, left: 0, right: 0 },
  navRow: { height: size.navBar, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', paddingHorizontal: space.gutter },
  smallTitle: { position: 'absolute', left: 88, right: 88, alignItems: 'center' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.s2 },
  fab: { position: 'absolute', right: space.gutter },
}));
