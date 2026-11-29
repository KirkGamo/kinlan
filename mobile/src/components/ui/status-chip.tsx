import { View } from 'react-native';

import { makeStyles, radius, space, useTheme, type ColorToken } from '@/theme';

import { Icon, type IconName } from './icons';
import { Text } from './text';

/**
 * Status is never colour alone (PRODUCT.md): every chip has a glyph and a word on a tinted fill.
 * Glyphs: checkmark (healthy), dot (new or waiting), warning triangle (down), minus (offline,
 * stale or unknown). Stale data is `neutral`, never `ok`: the caller decides, never green by default.
 */
export type ChipTone = 'ok' | 'new' | 'down' | 'neutral';

const TONE: Record<ChipTone, { color: 'green' | 'orange' | 'red' | 'text2'; tint: 'green' | 'orange' | 'red' | 'neutral'; icon: IconName }> = {
  ok: { color: 'green', tint: 'green', icon: 'checkmark' },
  new: { color: 'orange', tint: 'orange', icon: 'dot' },
  down: { color: 'red', tint: 'red', icon: 'warning' },
  neutral: { color: 'text2', tint: 'neutral', icon: 'minus' },
};

export function StatusChip({ tone, label }: { tone: ChipTone; label: string }) {
  const styles = useStyles();
  const { colors, tints } = useTheme();
  const t = TONE[tone];
  const fg = colors[t.color satisfies ColorToken];
  return (
    <View style={[styles.chip, { backgroundColor: tints[t.tint] }]} accessible accessibilityLabel={label}>
      <Icon name={t.icon} size={13} color={fg} weight={2.6} />
      <Text role="labelSmall" color={t.color}>
        {label}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space.s1,
    minHeight: 24,
    paddingLeft: space.s2 - 1,
    paddingRight: space.s2 + 2,
    borderRadius: radius.pill,
  },
}));
