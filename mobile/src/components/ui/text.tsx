import { Text as RNText, type TextProps as RNTextProps } from 'react-native';

import { FONT_FAMILY, type, useTheme, type ColorToken, type TypeRole } from '@/theme';

export type TextProps = Pick<
  RNTextProps,
  | 'children'
  | 'numberOfLines'
  | 'accessibilityRole'
  | 'accessibilityLabel'
  | 'accessibilityLiveRegion'
  | 'selectable'
  | 'testID'
> & {
  /** A type role from the theme (iOS text styles, or an older name); never a raw font size. */
  role?: TypeRole;
  /** A colour token. `yellow` text is drawn in `tint` (amber in light), since yellow fails as text on white. */
  color?: ColorToken;
  align?: 'left' | 'center' | 'right';
  /** Tabular figures, so changing numbers don't shift. */
  tabular?: boolean;
  /** Semibold within the role's size: values in facts. */
  strong?: boolean;
  /** Give up width in a row, so `numberOfLines` can end a long name in an ellipsis. */
  shrink?: boolean;
  /** Shrink the font (to 80 % at most) to keep one line in a narrow column (Android). */
  fit?: boolean;
};

const TABULAR = { fontVariant: ['tabular-nums' as const] };
const STRONG = { fontWeight: '600' as const };
const SHRINK = { flexShrink: 1 };

/** All text in the app goes through this, so every string uses a theme role and Inter. */
export function Text({ role = 'body', color = 'text', align, tabular, strong, shrink, fit, ...props }: TextProps) {
  const { colors } = useTheme();
  return (
    <RNText
      {...props}
      adjustsFontSizeToFit={fit}
      minimumFontScale={fit ? 0.8 : undefined}
      style={[
        { fontFamily: FONT_FAMILY, color: colors[color === 'yellow' ? 'tint' : color], textAlign: align },
        type[role],
        tabular && TABULAR,
        strong && STRONG,
        shrink && SHRINK,
      ]}
    />
  );
}
