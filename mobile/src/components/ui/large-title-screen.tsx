import { useNavigation } from 'expo-router';
import {
  cloneElement,
  type ComponentRef,
  type ComponentType,
  type Ref,
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Platform, View, type FlatList as RNFlatList, type FlatListProps, type RefreshControlProps } from 'react-native';
import { FlatList as GestureFlatList } from 'react-native-gesture-handler';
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

/**
 * The gesture library's FlatList (its scroll view takes part in gesture arbitration, so a swipeable
 * row or a button under the finger can't keep a fling from starting on Android), made animated so
 * the collapsing title follows its scroll on the UI thread.
 */
const AnimatedList = Animated.createAnimatedComponent(
  GestureFlatList as unknown as ComponentType<FlatListProps<unknown> & { ref?: Ref<RNFlatList<unknown>> }>,
);

/**
 * A long list under the large title, virtualized: rows outside the window are not drawn. The
 * screen's `children` render above the rows (after the title) and scroll with them.
 */
export type LargeTitleList<T> = {
  data: readonly T[];
  renderItem: (item: T, index: number) => ReactElement | null;
  keyExtractor: (item: T, index: number) => string;
  /** Called as the end comes near: load the next page. */
  onEndReached?: () => void;
  /** Drawn after the rows: a loader while the next page comes, an error line. */
  footer?: ReactNode;
  /** Anything else the rows read (selection, expanded groups), so they redraw when it changes. */
  extraData?: unknown;
};

export type LargeTitleScreenProps<T = unknown> = {
  children?: ReactNode;
  /** Switches the scroll view for a virtualized list (Alerts); the default stays a ScrollView. */
  list?: LargeTitleList<T>;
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
 * to refresh, and room under the floating tab bar are handled here. Pass `list` for a long,
 * virtualized list; the default is a ScrollView of `children`.
 */
export function LargeTitleScreen<T>({
  children,
  list,
  title,
  header,
  actions,
  scroll = true,
  refreshControl,
  fab,
  onReselectAtTop,
}: LargeTitleScreenProps<T>) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const tabInset = useContext(TabBarInsetContext);
  const ref = useAnimatedRef<Animated.ScrollView>();
  const listRef = useRef<RNFlatList<unknown>>(null);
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
      if (y.get() > 4) {
        ref.current?.scrollTo({ y: 0, animated: true });
        listRef.current?.scrollToOffset({ offset: 0, animated: true });
      } else atTop.current?.();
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
        {list ? (
          <AnimatedList
            ref={listRef}
            data={list.data}
            renderItem={({ item, index }) => list.renderItem(item as T, index)}
            keyExtractor={(item, index) => list.keyExtractor(item as T, index)}
            extraData={list.extraData}
            onEndReached={list.onEndReached}
            onEndReachedThreshold={0.6}
            initialNumToRender={14}
            windowSize={9}
            onScroll={onScroll}
            scrollEventThrottle={16}
            contentContainerStyle={[styles.listContent, { paddingTop: top, paddingBottom: tabInset + space.section * 3 }]}
            ListHeaderComponent={<View style={styles.listHeader}>{body}</View>}
            ListFooterComponent={list.footer ? <View style={styles.listFooter}>{list.footer}</View> : undefined}
            refreshControl={refresh}
          />
        ) : scroll ? (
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
  // List mode: rows sit flush (a day's rows form one inset group); the header keeps the gaps.
  listContent: { paddingHorizontal: space.gutter },
  listHeader: { gap: space.s3 },
  listFooter: { paddingTop: space.s3, gap: space.s3 },
  large: { paddingBottom: space.s1 },
  nav: { position: 'absolute', top: 0, left: 0, right: 0 },
  navRow: { height: size.navBar, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', paddingHorizontal: space.gutter },
  smallTitle: { position: 'absolute', left: 88, right: 88, alignItems: 'center' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.s2 },
  fab: { position: 'absolute', right: space.gutter },
}));
