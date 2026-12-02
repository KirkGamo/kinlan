import type { ComponentProps } from 'react';
import Svg, { G, Path } from 'react-native-svg';

import { decorative } from './svg-a11y';

/**
 * KinLAN's icon set (DESIGN.md "Icons"): SF-style glyphs drawn for this app on a 24-unit grid,
 * outlines at a 1.5 stroke with round caps and joins, and filled variants where a selected state
 * needs one (the tab bar). Not SF Symbols: Apple's licence doesn't allow them on Android or the web.
 *
 * Every icon is decorative: the word next to it carries the meaning (status is never an icon alone).
 */

type Part = { d: string; mode?: 'stroke' | 'fill' };
type Glyph = { outline: Part[]; fill?: Part[] };

/** A circle as a path. */
const circle = (cx: number, cy: number, r: number) =>
  `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

/** A rounded rectangle as a path. */
const rect = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}Z`;

/** An eight-tooth gear outline around (12, 12). */
function gear(teeth = 8, outer = 9.6, root = 7.4) {
  const step = (Math.PI * 2) / teeth;
  const pts: [number, number][] = [];
  for (let i = 0; i < teeth; i++) {
    const a = i * step - Math.PI / 2;
    pts.push([root, a - step * 0.3], [outer, a - step * 0.16], [outer, a + step * 0.16], [root, a + step * 0.3]);
  }
  const xy = ([r, a]: [number, number]) => `${(12 + r * Math.cos(a)).toFixed(2)} ${(12 + r * Math.sin(a)).toFixed(2)}`;
  return `M${pts.map(xy).join('L')}Z`;
}

const s = (d: string): Part => ({ d });
const f = (d: string): Part => ({ d, mode: 'fill' });

const CHECK = 'M5 12.5l4.5 4.5L19 7.5';
/** The almond of an open eye (Show password); eyeSlash adds the stroke through it. */
const EYE = 'M2.25 12C4.5 7.75 8 5.5 12 5.5s7.5 2.25 9.75 6.5c-2.25 4.25-5.75 6.5-9.75 6.5s-7.5-2.25-9.75-6.5Z';

export const GLYPHS = {
  // Tabs
  house: {
    outline: [s('M3.5 10.75 12 3.75l8.5 7'), s('M5.75 9.25v10a1 1 0 0 0 1 1H10v-5.5h4v5.5h3.25a1 1 0 0 0 1-1v-10')],
    fill: [
      f('M12 2.9a.9.9 0 0 1 .58.2l8.4 6.92a.85.85 0 0 1-1.08 1.31L19 10.6v8.65a2 2 0 0 1-2 2h-3.25v-5.75h-3.5v5.75H7a2 2 0 0 1-2-2V10.6l-.9.73a.85.85 0 0 1-1.08-1.31l8.4-6.92A.9.9 0 0 1 12 2.9Z'),
    ],
  },
  devices: {
    outline: [s(rect(2.75, 4.75, 13, 9.5, 1.5)), s('M1.25 17.75h12.5'), s(rect(16.75, 8.25, 6, 11.5, 1.5))],
    fill: [f(rect(2, 4, 14.5, 11, 2)), f(rect(0.5, 17, 14, 1.5, 0.75)), f(rect(16, 7.5, 7.5, 13, 2))],
  },
  bell: {
    outline: [s('M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.75h-15Z'), s('M10 20.75a2 2 0 0 0 4 0')],
    fill: [f('M12 3.75A6.75 6.75 0 0 0 5.25 10.5v5.75L3.5 18.4a.75.75 0 0 0 .58 1.23h15.84a.75.75 0 0 0 .58-1.23l-1.75-2.15V10.5A6.75 6.75 0 0 0 12 3.75Z'), s('M10 21a2 2 0 0 0 4 0')],
  },
  gear: {
    outline: [s(gear()), s(circle(12, 12, 3))],
    fill: [f(`${gear()}${circle(12, 12, 3)}`)],
  },
  // Devices and the path
  router: { outline: [s(rect(2.75, 12.75, 18.5, 7.5, 2)), s('M7 12.75V8.5'), s('M17 12.75V8.5'), s('M6.75 16.5h.01'), s('M10 16.5h.01'), s('M13.5 16.5h3.75')] },
  desktop: { outline: [s(rect(2.75, 3.75, 18.5, 12.5, 2)), s('M12 16.25v4'), s('M8.5 20.25h7')] },
  laptop: { outline: [s(rect(4.25, 5, 15.5, 10.5, 1.5)), s('M2.25 18.75h19.5')] },
  phone: { outline: [s(rect(6.75, 2.75, 10.5, 18.5, 2.5)), s('M10.5 18.25h3')] },
  tv: { outline: [s(rect(2.75, 4.25, 18.5, 12.5, 2)), s('M8 20.25h8'), s('M12 16.75v3.5')] },
  printer: { outline: [s('M6.75 9V3.75h10.5V9'), s('M6.75 17.25h-2a2 2 0 0 1-2-2V11a2 2 0 0 1 2-2h14.5a2 2 0 0 1 2 2v4.25a2 2 0 0 1-2 2h-2'), s('M6.75 13.75h10.5v6.5H6.75Z')] },
  question: { outline: [s(circle(12, 12, 9.25)), s('M9.6 9.4a2.5 2.5 0 1 1 3.5 2.3c-.7.33-1.1.95-1.1 1.7v.35'), s('M12 17h.01')] },
  globe: {
    outline: [
      s(circle(12, 12, 9.25)),
      s('M2.75 12h18.5'),
      s('M12 2.75c2.4 2.55 3.6 5.63 3.6 9.25s-1.2 6.7-3.6 9.25c-2.4-2.55-3.6-5.63-3.6-9.25S9.6 5.3 12 2.75Z'),
    ],
  },
  // Status
  checkmark: { outline: [s(CHECK)] },
  dot: { outline: [f(circle(12, 12, 5))] },
  /** More options: an alert's menu. */
  ellipsis: { outline: [f(circle(5.5, 12, 1.75)), f(circle(12, 12, 1.75)), f(circle(18.5, 12, 1.75))] },
  warning: {
    outline: [s('M10.27 4.25 2.7 17.5a2 2 0 0 0 1.73 3h15.14a2 2 0 0 0 1.73-3L13.73 4.25a2 2 0 0 0-3.46 0Z'), s('M12 9.25v4.25'), s('M12 17h.01')],
  },
  minus: { outline: [s('M6 12h12')] },
  // Controls
  xmark: { outline: [s('M6.5 6.5l11 11'), s('M17.5 6.5l-11 11')] },
  chevronDown: { outline: [s('M6.5 9.25 12 14.75l5.5-5.5')] },
  chevronUp: { outline: [s('M6.5 14.75 12 9.25l5.5 5.5')] },
  chevronRight: { outline: [s('M9.25 5.5 15.75 12l-6.5 6.5')] },
  chevronLeft: { outline: [s('M14.75 5.5 8.25 12l6.5 6.5')] },
  plus: { outline: [s('M12 5v14'), s('M5 12h14')] },
  search: { outline: [s(circle(10.5, 10.5, 6.25)), s('M15.25 15.25 20.5 20.5')] },
  eye: { outline: [s(EYE), s(circle(12, 12, 3.25))] },
  eyeSlash: { outline: [s(EYE), s(circle(12, 12, 3.25)), s('M4.25 3.75l15.5 16.5')] },
  // Field errors: a circled exclamation mark beside the message
  alert: { outline: [s(circle(12, 12, 9.25)), s('M12 7.5v5.25'), s('M12 16.5h.01')] },
  // An InfoButton: a circled "i" that opens a short explainer sheet
  info: { outline: [s(circle(12, 12, 9.25)), s('M12 11v5.5'), s('M12 7.5h.01')] },
  // Features
  layers: { outline: [s('M12 3.5 3 8.25 12 13l9-4.75Z'), s('M3 12.25 12 17l9-4.75'), s('M3 16.25 12 21l9-4.75')] },
  pulse: { outline: [s('M2.75 12h4l2.5-6.25 4.5 12.5 2.5-6.25h5')] },
  person: { outline: [s(circle(12, 8, 3.75)), s('M4.75 20.25a7.25 7.25 0 0 1 14.5 0')] },
  doc: { outline: [s('M13.75 2.75H6.75a2 2 0 0 0-2 2v14.5a2 2 0 0 0 2 2h10.5a2 2 0 0 0 2-2V8.25Z'), s('M13.75 2.75v5.5h5.5'), s('M8.5 13h7'), s('M8.5 16.75h5')] },
  // Security Checkup: a shield with a check; copy (two sheets) for the hardware address.
  shield: {
    outline: [s('M12 2.75 4.75 5.5v5.75c0 4.6 3.05 8.4 7.25 10 4.2-1.6 7.25-5.4 7.25-10V5.5Z'), s('M8.75 12.25l2.25 2.25 4.25-4.5')],
  },
  copy: { outline: [s(rect(8.75, 8.75, 12.5, 12.5, 2)), s('M15.25 8.75V4.75a2 2 0 0 0-2-2h-8.5a2 2 0 0 0-2 2v8.5a2 2 0 0 0 2 2h4')] },
  // The map's full-screen button: four corners pointing out
  expand: { outline: [s('M4.5 9.5v-5h5'), s('M14.5 4.5h5v5'), s('M19.5 14.5v5h-5'), s('M9.5 19.5h-5v-5'), s('M4.75 4.75 10 10'), s('M19.25 19.25 14 14')] },
} satisfies Record<string, Glyph>;

export type IconName = keyof typeof GLYPHS;

/**
 * The glyph's shapes, for drawing inside an existing <Svg> (the device map). Place it with a
 * transform on a parent <G>; it draws on the 24-unit grid.
 */
export function IconGlyph({
  name,
  color,
  variant = 'outline',
  weight = 1.5,
}: {
  name: IconName;
  color: string;
  variant?: 'outline' | 'fill';
  /** Stroke width on the 24 grid; small icons (chips) read better a little heavier. */
  weight?: number;
}) {
  const g: Glyph = GLYPHS[name];
  const parts = (variant === 'fill' && g.fill) || g.outline;
  return (
    <G>
      {parts.map((p, i) =>
        p.mode === 'fill' ? (
          <Path key={i} d={p.d} fill={color} fillRule="evenodd" />
        ) : (
          <Path key={i} d={p.d} fill="none" stroke={color} strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" />
        ),
      )}
    </G>
  );
}

/** One icon from the set, at `size` (default 24) in `color`. */
export function Icon({
  name,
  size = 24,
  color,
  variant = 'outline',
  weight,
  style,
}: {
  name: IconName;
  size?: number;
  color: string;
  variant?: 'outline' | 'fill';
  weight?: number;
  style?: ComponentProps<typeof Svg>['style'];
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" style={style} {...decorative}>
      <IconGlyph name={name} color={color} variant={variant} weight={weight} />
    </Svg>
  );
}
