import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Text } from '@/components/ui';
import { makeStyles, space } from '@/theme';

/**
 * A pushed screen in the iOS shape (Diagnose, Connection, Report): the grouped background under
 * the native stack header, inset grouped content 16 dp from the edges, and room above the home
 * indicator. Caps its width on wide web, like the sheets.
 */
export function PushedPage({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return (
    <SafeAreaView edges={['bottom']} style={styles.root}>
      <ScrollView contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * A titled block that isn't a list (a chart's hero card): the same header and footer as a
 * GroupedSection, plus an optional note on the right of the header ("drag to read").
 */
export function HeroSection({
  header,
  end,
  footer,
  children,
}: {
  header: string;
  end?: string;
  footer?: string;
  children: ReactNode;
}) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <View style={styles.headText}>
          <Text role="footnote" color="text2" accessibilityRole="header">
            {header}
          </Text>
        </View>
        {end ? (
          <Text role="footnote" color="text2">
            {end}
          </Text>
        ) : null}
      </View>
      {children}
      {footer ? (
        <Text role="footnote" color="text2">
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  root: { flex: 1, backgroundColor: colors.groupedBackground },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    paddingHorizontal: space.gutter,
    paddingTop: space.s2,
    paddingBottom: space.section * 2,
    gap: space.s4,
  },
  // Matches GroupedSection's spacing, so cards and lists line up down the page.
  section: { gap: space.s2 - 2, paddingTop: space.s2 },
  head: { flexDirection: 'row', alignItems: 'flex-end', gap: space.s3 },
  headText: { flex: 1 },
}));
