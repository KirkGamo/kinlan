/**
 * Colour tokens (DESIGN.md "Colour"): iOS-style semantic pairs, one palette per appearance. The
 * app follows the phone's light or dark setting; screens read the active palette through
 * `useTheme()` or `makeStyles()` and never import a palette directly.
 *
 * Contrast (checked on white, #F2F2F7, black and #1C1C1E): every text colour is at least 4.5:1 on
 * the surfaces it sits on, icons and rings at least 3:1 (bar the yellow shapes DESIGN.md exempts,
 * whose meaning is also told in text). Yellow is brand and selection only, never
 * a status. Yellow shapes, dark text: shapes stay bright yellow in both appearances (`accent`), text
 * and glyphs on or beside them use `accentInk` (black in light), and amber `tint` is kept for small
 * text links on light surfaces, where yellow text would be unreadable.
 */

export type Scheme = 'light' | 'dark';

type Palette = {
  // Backgrounds: plain screens
  systemBackground: string;
  secondarySystemBackground: string;
  tertiarySystemBackground: string;
  // Backgrounds: grouped screens (the default in KinLAN)
  groupedBackground: string;
  secondaryGroupedBackground: string; // cards and inset groups
  tertiaryGroupedBackground: string; // a surface inside a card
  // Lines
  separator: string; // the hairline between rows (translucent)
  opaqueSeparator: string; // borders that must not show what's behind
  // Text
  label: string;
  secondaryLabel: string;
  tertiaryLabel: string; // placeholders and disabled only, never sentences
  // Fills (translucent greys for controls on any surface)
  fill: string;
  secondaryFill: string;
  tertiaryFill: string;
  quaternaryFill: string;
  highlight: string; // a pressed row
  thumb: string; // the segmented control's selected segment
  // Brand
  yellow: string; // the fill: buttons, selection, the mark
  onYellow: string;
  tint: string; // small tinted text links (and the glyph inside one): amber in light, yellow in dark
  accent: string; // shapes: gauge arc, chart line, rings, loader dots (yellow in both)
  accentFill: string; // the active tab's pill: solid yellow in light, a yellow tint in dark
  accentInk: string; // text and glyphs on a yellow or tinted fill, and accent glyphs on plain surfaces
  // Status: text-safe on every surface, light and dark variants
  green: string;
  orange: string;
  red: string;
  onRed: string; // text on a red fill (badges)
  onGreen: string;
  onTile: string; // a glyph on a coloured row tile
  // The five lights
  unlit: string; // a light that isn't lit
  unlitRing: string;
  // Materials: the solid fallback where a blur isn't available
  bar: string;
  barBorder: string;

  // Older names, kept so existing screens render in both appearances (DESIGN.md "Old names").
  /** = groupedBackground */
  bg: string;
  /** = secondaryGroupedBackground */
  card: string;
  /** = tertiaryFill: a control or tile on a card */
  raised: string;
  /** = opaqueSeparator */
  border: string;
  /** = label */
  text: string;
  /** = secondaryLabel */
  text2: string;
};

const light: Palette = {
  systemBackground: '#FFFFFF',
  secondarySystemBackground: '#F2F2F7',
  tertiarySystemBackground: '#FFFFFF',
  groupedBackground: '#F2F2F7',
  secondaryGroupedBackground: '#FFFFFF',
  tertiaryGroupedBackground: '#F2F2F7',
  separator: 'rgba(60, 60, 67, 0.29)',
  opaqueSeparator: '#C6C6C8',
  label: '#000000',
  secondaryLabel: '#6C6C70', // 5.2:1 on white, 4.7:1 on #F2F2F7
  tertiaryLabel: '#AEAEB2',
  fill: 'rgba(120, 120, 128, 0.2)',
  secondaryFill: 'rgba(120, 120, 128, 0.16)',
  tertiaryFill: 'rgba(118, 118, 128, 0.12)',
  quaternaryFill: 'rgba(116, 116, 128, 0.08)',
  highlight: '#D1D1D6',
  thumb: '#FFFFFF',
  yellow: '#FFD60A',
  onYellow: '#000000', // 14.9:1
  tint: '#8A5C00', // 5.8:1 on white, 5.2:1 on the grouped grey: text links only
  accent: '#FFD60A', // 1.4:1 on white: only shapes whose meaning is also told in text (DESIGN.md)
  accentFill: '#FFD60A',
  accentInk: '#000000', // 14.9:1 on yellow, over 16:1 on the tinted fill
  green: '#1F7A35', // 5.4:1 on white; 4.8:1 in its chip
  orange: '#A84300', // 6.1:1 on white; 5.4:1 in its chip
  red: '#C70012', // 6.1:1 on white; 5.2:1 in its chip
  onRed: '#FFFFFF', // 6.1:1
  onGreen: '#FFFFFF',
  onTile: '#FFFFFF',
  unlit: '#E5E5EA',
  unlitRing: '#8E8E93', // 3.3:1 on white
  bar: 'rgba(249, 249, 249, 0.94)',
  barBorder: 'rgba(0, 0, 0, 0.3)',

  bg: '#F2F2F7',
  card: '#FFFFFF',
  raised: 'rgba(118, 118, 128, 0.12)',
  border: '#C6C6C8',
  text: '#000000',
  text2: '#6C6C70',
};

const dark: Palette = {
  systemBackground: '#000000',
  secondarySystemBackground: '#1C1C1E',
  tertiarySystemBackground: '#2C2C2E',
  groupedBackground: '#000000',
  secondaryGroupedBackground: '#1C1C1E',
  tertiaryGroupedBackground: '#2C2C2E',
  separator: 'rgba(84, 84, 88, 0.65)',
  opaqueSeparator: '#38383A',
  label: '#FFFFFF',
  secondaryLabel: '#A1A1A8', // 6.6:1 on #1C1C1E
  tertiaryLabel: '#636366',
  fill: 'rgba(120, 120, 128, 0.36)',
  secondaryFill: 'rgba(120, 120, 128, 0.32)',
  tertiaryFill: 'rgba(118, 118, 128, 0.24)',
  quaternaryFill: 'rgba(118, 118, 128, 0.18)',
  highlight: '#3A3A3C',
  thumb: '#636366',
  yellow: '#FFD60A',
  onYellow: '#000000',
  tint: '#FFD60A', // 12:1 on #1C1C1E
  accent: '#FFD60A',
  accentFill: 'rgba(255, 214, 10, 0.16)', // = tints.yellow
  accentInk: '#FFD60A',
  green: '#30D158', // 8.4:1 on #1C1C1E
  orange: '#FF9F0A', // 8.3:1
  red: '#FF6961', // 6.0:1; iOS's accessible dark red, since #FF453A fails in a chip
  onRed: '#000000', // 7.5:1
  onGreen: '#000000',
  onTile: '#FFFFFF',
  unlit: '#2C2C2E',
  unlitRing: '#757579', // 3.7:1 on #1C1C1E
  bar: 'rgba(22, 22, 23, 0.94)',
  barBorder: 'rgba(255, 255, 255, 0.16)',

  bg: '#000000',
  card: '#1C1C1E',
  raised: 'rgba(118, 118, 128, 0.24)',
  border: '#38383A',
  text: '#FFFFFF',
  text2: '#A1A1A8',
};

export const palettes: Record<Scheme, Palette> = { light, dark };

/** Tinted chip backgrounds behind status text (the text uses the full colour). */
export const tintsBy: Record<Scheme, { green: string; orange: string; red: string; yellow: string; neutral: string }> = {
  light: {
    green: 'rgba(52, 199, 89, 0.14)',
    orange: 'rgba(255, 149, 0, 0.14)',
    red: 'rgba(255, 59, 48, 0.12)',
    yellow: 'rgba(255, 214, 10, 0.2)',
    neutral: 'rgba(118, 118, 128, 0.12)',
  },
  dark: {
    green: 'rgba(48, 209, 88, 0.16)',
    orange: 'rgba(255, 159, 10, 0.16)',
    red: 'rgba(255, 69, 58, 0.16)',
    yellow: 'rgba(255, 214, 10, 0.16)',
    neutral: 'rgba(118, 118, 128, 0.24)',
  },
};

/** The glow ring around a lit status light: its own colour at about a fifth strength. */
export const glowsBy: Record<Scheme, { green: string; orange: string; red: string }> = {
  light: { green: 'rgba(31, 122, 53, 0.18)', orange: 'rgba(168, 67, 0, 0.18)', red: 'rgba(199, 0, 18, 0.18)' },
  dark: { green: 'rgba(48, 209, 88, 0.2)', orange: 'rgba(255, 159, 10, 0.22)', red: 'rgba(255, 105, 97, 0.24)' },
};

/** Soft strokes: a passed Diagnose rail and a destructive hairline. */
export const strokesBy: Record<Scheme, { green: string; red: string }> = {
  light: { green: 'rgba(31, 122, 53, 0.35)', red: 'rgba(199, 0, 18, 0.4)' },
  dark: { green: 'rgba(48, 209, 88, 0.35)', red: 'rgba(255, 105, 97, 0.45)' },
};

/** The scrim under sheets: lighter in light, as on iOS. */
export const scrimBy: Record<Scheme, string> = {
  light: 'rgba(0, 0, 0, 0.35)',
  dark: 'rgba(0, 0, 0, 0.6)',
};

export type ColorToken = keyof Palette;
export type { Palette };
