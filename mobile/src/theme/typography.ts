import type { TextStyle } from 'react-native';

/**
 * Type (DESIGN.md "Typography"): Inter at the iOS text-style sizes. Sizes are in sp, so they
 * follow the phone's text-size setting. Inter runs a little wider than SF, so the larger styles
 * track slightly tighter.
 */
export const FONT_FAMILY = 'Inter';

type Role = Pick<TextStyle, 'fontSize' | 'lineHeight' | 'fontWeight' | 'letterSpacing' | 'textTransform'>;

const ios = {
  /** 34/41 bold · tab-screen titles */
  largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: '700', letterSpacing: -0.7 },
  /** 28/34 bold · the verdict, the root cause, a result */
  title1: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.5 },
  /** 22/28 bold · sheet titles, pushed-screen titles */
  title2: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.35 },
  /** 20/25 semibold */
  title3: { fontSize: 20, lineHeight: 25, fontWeight: '600', letterSpacing: -0.3 },
  /** 17/22 semibold · row titles, buttons, the nav-bar title */
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.25 },
  /** 17/22 regular · sentences */
  body: { fontSize: 17, lineHeight: 22, fontWeight: '400', letterSpacing: -0.25 },
  /** 16/21 regular */
  callout: { fontSize: 16, lineHeight: 21, fontWeight: '400', letterSpacing: -0.2 },
  /** 15/20 regular · row subtitles */
  subheadline: { fontSize: 15, lineHeight: 20, fontWeight: '400', letterSpacing: -0.15 },
  /** 13/18 regular · section headers and footers, secondary lines */
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: '400', letterSpacing: -0.05 },
  /** 12/16 regular · captions */
  caption1: { fontSize: 12, lineHeight: 16, fontWeight: '400', letterSpacing: 0 },
  /** 11/13 regular · tab-bar labels, the smallest captions */
  caption2: { fontSize: 11, lineHeight: 13, fontWeight: '500', letterSpacing: 0.05 },
} as const satisfies Record<string, Role>;

/**
 * The older role names, mapped onto the iOS styles so existing screens keep working. New code uses
 * the iOS names above.
 */
const legacy = {
  /** → largeTitle · the health score */
  display: ios.largeTitle,
  /** → title2 · site name, sheet and pushed-screen titles */
  titleLarge: ios.title2,
  /** → headline · row, person and check titles */
  title: ios.headline,
  /** → footnote · secondary lines, facts, captions */
  bodySmall: ios.footnote,
  /** → headline · buttons */
  label: ios.headline,
  /** → caption1, semibold · chips, small controls */
  labelSmall: { ...ios.caption1, fontWeight: '600' },
  /** → footnote · section headers (the old uppercase silkscreen label, retired) */
  silk: ios.footnote,
} as const satisfies Record<string, Role>;

export const type = { ...ios, ...legacy } as const;

export type TypeRole = keyof typeof type;
