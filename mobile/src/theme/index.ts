/**
 * The KinLAN theme. Screens and components import tokens from here and never hard-code colours
 * or sizes (CLAUDE.md). Source of truth: DESIGN.md.
 *
 * Colours follow the phone's light or dark setting, so they're never imported as constants:
 * read them with `useTheme()` in a component, or `makeStyles((t) => ({ ... }))` for styles.
 */
export { palettes, type ColorToken, type Palette, type Scheme } from './colors';
export { makeStyles, themes, useScheme, useTheme, type Theme } from './theme';
export { motion, radius, size, space, touch } from './layout';
export { FONT_FAMILY, type, type TypeRole } from './typography';
