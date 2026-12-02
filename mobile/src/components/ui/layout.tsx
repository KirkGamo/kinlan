import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { makeStyles, radius, space } from '@/theme';

import { LargeTitleScreen, type LargeTitleScreenProps } from './large-title-screen';
import { Text } from './text';

/**
 * A tab screen: the large-title shell (grouped ground, collapsing title, translucent nav bar,
 * room under the tab bar). Kept under its old name; new screens can use LargeTitleScreen.
 */
export function Screen<T>(props: LargeTitleScreenProps<T>) {
  return <LargeTitleScreen {...props} />;
}

/** A hero card: 12-pt corners on the grouped surface, no shadow, no border. */
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const styles = useStyles();
  return <View style={[styles.card, style]}>{children}</View>;
}

/**
 * A section header (iOS): footnote in the secondary colour, with more space above than below.
 * `end` sits on the right; `endLink` tints it, as the visible cue that the header opens something.
 */
export function SectionLabel({
  children,
  end,
  endLink,
  info,
}: {
  children: string;
  end?: string;
  endLink?: boolean;
  /** An InfoButton beside the header, for what a long footer used to say. */
  info?: ReactNode;
}) {
  const styles = useStyles();
  return (
    <View style={styles.label}>
      <View style={styles.title}>
        <Text role="footnote" color="text2">
          {children}
        </Text>
        {info}
      </View>
      {end ? (
        <Text role="footnote" color={endLink ? 'tint' : 'text2'}>
          {end}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  card: {
    backgroundColor: colors.secondaryGroupedBackground,
    borderRadius: radius.card,
    borderCurve: 'continuous',
    padding: space.card,
    gap: space.s2,
  },
  label: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: space.s5,
    marginBottom: -space.s1,
    paddingHorizontal: space.s4,
  },
  title: { flexDirection: 'row', alignItems: 'center', gap: space.s2 },
}));
