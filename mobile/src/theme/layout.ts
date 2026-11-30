import { Platform } from 'react-native';
import { Easing } from 'react-native-reanimated';

/** Spacing on a 4-dp grid. In dp, so it doesn't grow with text size. */
export const space = {
  s1: 4,
  s2: 8,
  s3: 12,
  s4: 16,
  s5: 20,
  s6: 24,
  s8: 32,
  gutter: 16, // screen side margin (iOS inset grouped)
  card: 16, // inside cards and sheets
  item: 8, // between rows of one group
  section: 32, // above a section header; 8 below
} as const;

/** Corners (iOS): 10 on inset groups, 12 on cards, buttons and sheets. Never pills for buttons. */
export const radius = {
  card: 12,
  group: 10, // inset grouped sections
  row: 10,
  sheet: 12,
  button: 12,
  tile: 7, // the icon tile at the start of a row (iOS Settings)
  field: 10, // text fields and the search field
  inner: 8, // panels inside a card or row (Diagnose detail, pairing digits)
  small: 6, // ping reply cells, skeleton bars
  segment: 9, // the segmented control's track (its thumb is 7)
  pill: 999, // chips, badges and round icons only
} as const;

/** Component sizes used on more than one screen. */
export const size = {
  row: 44, // the minimum grouped row (iOS); rows with a subtitle grow to fit
  loading: 120, // a card that only holds a loader
  well: 40, // round icon wells and avatars in rows
  tileIcon: 29, // the icon tile at the start of a row
  navBar: 44, // the nav bar under the status bar
  tabBar: 64, // the floating tab bar's capsule (its ends are fully round: radius = tabBar / 2)
  tabBarGap: 12, // between the floating tab bar and the bottom safe-area inset
  tabPill: 52, // the active tab's tinted pill inside the capsule
  button: 50, // filled and tinted buttons
} as const;

/** Touch targets: 44 pt (iOS), raised to Android's 48 dp. */
export const touch = { min: Platform.OS === 'android' ? 48 : 44 } as const;

/**
 * Motion system (DESIGN.md "Motion"). Only transform and opacity animate. Springs are critically
 * damped (no bounce on content); Reduce Motion turns every movement into a short fade and stops
 * loops. The five lights' ignite is the one signature moment.
 */
export const motion = {
  press: 120,
  small: 220,
  screen: 350,
  lightStagger: 110,
  reducedFade: 150,
  /** Reanimated withSpring configs. */
  spring: {
    /** Sheets, bars, segment thumbs: about 0.35 s, no overshoot. */
    standard: { damping: 20, stiffness: 220, mass: 1, overshootClamping: false },
    /** Small things that follow a finger: a little quicker. */
    snappy: { damping: 20, stiffness: 320, mass: 0.8 },
  },
  easing: {
    decelerate: Easing.bezier(0.05, 0.7, 0.1, 1), // arrivals
    standard: Easing.bezier(0.2, 0, 0, 1), // changes in place
    accelerate: Easing.bezier(0.3, 0, 0.8, 0.15), // exits
  },
} as const;
