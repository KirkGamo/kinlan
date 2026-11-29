import { BlurTargetView, BlurView } from 'expo-blur';
import type { ComponentRef, ReactNode, RefObject } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { makeStyles, useTheme } from '@/theme';

/** A view that a BlurBar can blur on Android (elsewhere it's a plain View). */
export const BlurTarget = BlurTargetView;
export type BlurTargetRef = RefObject<ComponentRef<typeof View> | null>;

/**
 * The translucent material behind the tab bar, nav bars and sheet heads (DESIGN.md "Materials").
 * Blur only goes here: never on content.
 *
 * - Web: a real backdrop-filter blur over a light or dark wash.
 * - Android: expo-blur's blur, which needs the content it blurs wrapped in a `BlurTarget` and passed
 *   as `target`; it falls back to a translucent solid on Android 11 and older. Without a target,
 *   the bar is the translucent solid (`colors.bar`).
 * - iOS (not a target, but it works): the system material.
 *
 * `hairline` draws the 0.5-pt separator on the edge that meets content.
 */
export function BlurBar({
  children,
  style,
  hairline,
  target,
  pointerEvents,
}: {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  hairline?: 'top' | 'bottom';
  target?: BlurTargetRef;
  pointerEvents?: 'box-none' | 'none' | 'auto';
}) {
  const t = useTheme();
  const styles = useStyles();
  const solid = Platform.OS === 'android' && !target;
  return (
    <View style={[styles.bar, hairline === 'top' && styles.top, hairline === 'bottom' && styles.bottom, style]} pointerEvents={pointerEvents}>
      {solid ? (
        <View style={[StyleSheet.absoluteFill, styles.solid]} />
      ) : (
        <BlurView
          tint={t.blurTint}
          intensity={90}
          blurMethod="dimezisBlurViewSdk31Plus"
          blurTarget={target}
          style={StyleSheet.absoluteFill}
        />
      )}
      {children}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  bar: { overflow: 'hidden' },
  solid: { backgroundColor: colors.bar },
  top: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.barBorder },
  bottom: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.barBorder },
}));
