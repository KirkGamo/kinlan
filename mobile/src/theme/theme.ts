import { StyleSheet, useColorScheme } from 'react-native';

import { glowsBy, palettes, scrimBy, strokesBy, tintsBy, type Scheme } from './colors';

/** Everything that changes between light and dark. */
function build(scheme: Scheme) {
  return {
    scheme,
    dark: scheme === 'dark',
    colors: palettes[scheme],
    tints: tintsBy[scheme],
    glows: glowsBy[scheme],
    strokes: strokesBy[scheme],
    scrim: scrimBy[scheme],
    /** The expo-blur tint for bars and sheets in this appearance. */
    blurTint: scheme === 'dark' ? ('systemMaterialDark' as const) : ('systemMaterialLight' as const),
  };
}

export type Theme = ReturnType<typeof build>;

export const themes: Record<Scheme, Theme> = { light: build('light'), dark: build('dark') };

/** The active appearance: follows the phone (or the browser's prefers-color-scheme). */
export function useScheme(): Scheme {
  return useColorScheme() === 'dark' ? 'dark' : 'light';
}

/** The active theme. Use it for colours passed as props (SVG fills, RefreshControl, icons). */
export function useTheme(): Theme {
  return themes[useScheme()];
}

/**
 * Theme-aware styles. Call at module level, then call the returned hook in the component:
 *
 *   const useStyles = makeStyles(({ colors }) => ({ card: { backgroundColor: colors.card } }));
 *   function Card() { const styles = useStyles(); ... }
 *
 * Both appearances are built once, up front, so switching is free and nothing re-creates styles
 * on render.
 */
type NamedStyles = Parameters<typeof StyleSheet.create>[0];

export function makeStyles<T extends NamedStyles>(fn: (t: Theme) => T & NamedStyles): () => Readonly<T> {
  const sheets: Record<Scheme, Readonly<T>> = {
    light: StyleSheet.create(fn(themes.light)),
    dark: StyleSheet.create(fn(themes.dark)),
  };
  return function useStyles() {
    return sheets[useScheme()];
  };
}
