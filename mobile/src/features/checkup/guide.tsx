import { StyleSheet, View } from 'react-native';

import { Icon, Text } from '@/components/ui';
import { makeStyles, radius, space, touch, useTheme } from '@/theme';

import { TIP_CAVEAT, type MakerTip } from './steps';

/** A footnote sentence in the footer style, 16 dp in like the group text. */
export function Note({ children, color = 'text2' }: { children: string; color?: 'text2' | 'orange' | 'red' }) {
  const styles = useStyles();
  return (
    <View style={styles.note}>
      <Text role="footnote" color={color} accessibilityRole={color === 'red' ? 'alert' : undefined}>
        {children}
      </Text>
    </View>
  );
}

/** A header for a block inside a sheet: footnote, secondary, 16 dp in. */
export function SheetHeader({ title }: { title: string }) {
  const styles = useStyles();
  return (
    <View style={styles.header}>
      <Text role="footnote" color="text2" accessibilityRole="header">
        {title}
      </Text>
    </View>
  );
}

/** Numbered steps as an inset group on the sheet: a round number, then the sentence. */
export function Steps({ steps }: { steps: string[] }) {
  const styles = useStyles();
  return (
    <View style={styles.group}>
      {steps.map((step, i) => (
        <View key={i} style={styles.step} accessible accessibilityLabel={`Step ${i + 1}. ${step}`}>
          <View style={styles.number}>
            <Text role="footnote" color="text" strong tabular>
              {String(i + 1)}
            </Text>
          </View>
          <View style={styles.stepText}>
            <Text role="body">{step}</Text>
          </View>
          {i === 0 ? null : <View style={styles.hairline} />}
        </View>
      ))}
    </View>
  );
}

/** Where to look on this maker's routers, when the router's maker is one we know. */
export function MakerTipCard({ tip }: { tip: MakerTip }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.group} accessible accessibilityLabel={`Tip for ${tip.maker} routers. ${tip.text} ${TIP_CAVEAT}`}>
      <View style={styles.tip}>
        <Icon name="router" size={20} color={colors.accentInk} weight={1.75} />
        <View style={styles.stepText}>
          <Text role="subheadline" strong>{`${tip.maker} routers`}</Text>
          <Text role="subheadline">{tip.text}</Text>
          <Text role="footnote" color="text2">
            {TIP_CAVEAT}
          </Text>
        </View>
      </View>
    </View>
  );
}

const NUMBER = 24;

const useStyles = makeStyles(({ colors }) => ({
  note: { paddingHorizontal: space.s4 },
  header: { paddingHorizontal: space.s4, paddingTop: space.s2 },
  group: {
    backgroundColor: colors.tertiaryGroupedBackground,
    borderRadius: radius.group,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  step: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.s3,
    paddingHorizontal: space.s4,
    paddingVertical: space.s3,
  },
  number: {
    width: NUMBER,
    height: NUMBER,
    borderRadius: radius.pill,
    backgroundColor: colors.tertiaryFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { flex: 1, gap: 2 },
  hairline: {
    position: 'absolute',
    top: 0,
    left: space.s4 + NUMBER + space.s3,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.separator,
  },
  tip: { flexDirection: 'row', alignItems: 'flex-start', gap: space.s3, padding: space.s4 },
}));
