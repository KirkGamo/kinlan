import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { haptics } from '@/haptics';
import { makeStyles, radius, size, space, useTheme } from '@/theme';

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

/**
 * The tab layout for Android and the web (DESIGN.md "Tab bar"): one JS tabs navigator with
 * KinLAN's own bar, so both platforms look and behave the same. Screens draw under the bar (it's
 * translucent) and get its height through TabBarInsetContext.
 */
export function TabsShell({ badges }: { badges?: Partial<Record<string, number>> }) {
  const insets = useSafeAreaInsets();
  return (
    <TabBarInsetContext.Provider value={size.tabBar + insets.bottom}>
      <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <TabBar {...props} badges={badges} />}>
        {TABS.map((t) => (
          <Tabs.Screen key={t.name} name={t.name} options={{ title: t.label }} />
        ))}
      </Tabs>
    </TabBarInsetContext.Provider>
  );
}

/**
 * Translucent blurred material with a hairline top; icon and label per tab; the active tab's icon
 * is filled and tinted. A repeat tap on the active tab reaches the screen as `tabPress` (scroll to
 * the top, then clear a filter); changing tab ticks.
 */
export function TabBar({ state, emitter, navigateToTab, badges }: BottomTabBarProps & { badges?: Partial<Record<string, number>> }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <BlurBar hairline="top" style={[styles.bar, { paddingBottom: insets.bottom }]}>
      <View style={styles.row} role="tablist">
        {state.routes.map((route, i) => {
          const spec = TABS.find((t) => t.name === route.name);
          if (!spec) return null;
          const focused = state.index === i;
          const badge = badges?.[route.name] ?? 0;
          const color = focused ? colors.tint : colors.text2;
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
                <Icon name={spec.icon} variant={focused ? 'fill' : 'outline'} size={26} color={color} weight={1.6} />
                {badge ? (
                  <View style={styles.badge}>
                    <Text role="caption2" color="onRed" tabular strong>
                      {badge > 99 ? '99+' : String(badge)}
                    </Text>
                  </View>
                ) : null}
              </View>
              <Text role="caption2" color={focused ? 'tint' : 'text2'} strong={focused} numberOfLines={1}>
                {spec.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </BlurBar>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  row: { height: size.tabBar, flexDirection: 'row' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 1, paddingTop: space.s1 },
  pressed: { opacity: 0.6 },
  badge: {
    position: 'absolute',
    top: -3,
    left: 17,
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
