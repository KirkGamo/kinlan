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
 * - Android: an opaque `systemBackground` solid, so no content shows through. expo-blur's Android
 *   blur is too faint to keep labels readable, so `target` is ignored there; pair it with a
 *   `hairline` to mark the edge.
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
  const solid = Platform.OS === 'android';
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
  solid: { backgroundColor: colors.systemBackground },
  top: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.barBorder },
  bottom: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.barBorder },
}));
