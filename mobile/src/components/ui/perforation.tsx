import { useId, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Defs, Mask, Pattern, RadialGradient, Rect, Stop } from 'react-native-svg';
import { decorative } from './svg-a11y';

import { colors } from '@/theme';

/**
 * The perforated texture (brand.md: verdict card and splash only): a 9-dp grid of faint dots,
 * strongest at the top-right corner and gone by about 60% of the way across (prototype `.perf`).
 * Sits behind the card's content; the card must clip its corners (overflow: hidden).
 * `from="center"` is the splash's version: strongest just above the middle, fading out evenly.
 *
 * The fade is drawn in measured pixels (userSpaceOnUse), not in the box's own units: those
 * stretch with the card's shape, and Android and the web stretch them differently, so on the web
 * the dots covered the whole top of the verdict card (harden pass, #96).
 */
export function Perforation({ from = 'corner' }: { from?: 'corner' | 'center' }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const onLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    if (!size || size.w !== w || size.h !== h) setSize({ w, h });
  };
  const fade = size
    ? from === 'center'
      ? { cx: size.w / 2, cy: size.h * 0.46, r: Math.max(size.w, size.h) * 0.5 }
      : { cx: size.w, cy: 0, r: size.w * 0.6 }
    : null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" onLayout={onLayout}>
      {size && fade ? (
        <Svg width={size.w} height={size.h} {...decorative}>
          <Defs>
            <Pattern id={`dots${id}`} width={9} height={9} patternUnits="userSpaceOnUse">
              <Circle cx={4.5} cy={4.5} r={1.1} fill={colors.text} fillOpacity={0.08} />
            </Pattern>
            <RadialGradient id={`fade${id}`} gradientUnits="userSpaceOnUse" cx={fade.cx} cy={fade.cy} r={fade.r} fx={fade.cx} fy={fade.cy}>
              <Stop offset="0" stopColor="#fff" stopOpacity={1} />
              <Stop offset="1" stopColor="#fff" stopOpacity={0} />
            </RadialGradient>
            <Mask id={`mask${id}`} maskUnits="userSpaceOnUse" x={0} y={0} width={size.w} height={size.h}>
              <Rect x={0} y={0} width={size.w} height={size.h} fill={`url(#fade${id})`} />
            </Mask>
          </Defs>
          <Rect x={0} y={0} width={size.w} height={size.h} fill={`url(#dots${id})`} mask={`url(#mask${id})`} />
        </Svg>
      ) : null}
    </View>
  );
}
