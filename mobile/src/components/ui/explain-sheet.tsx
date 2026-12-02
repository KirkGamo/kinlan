import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { haptics } from '@/haptics';
import { makeStyles, radius, space, touch, useTheme } from '@/theme';

import { Icon, type IconName } from './icons';
import { Sheet } from './sheet';
import { Text } from './text';

/** What an explainer says: one plain sentence, and a little more only if it helps. */
export type ExplainContent = {
  title: string;
  /** The glyph in the head's tile. Defaults to `info`. */
  icon?: IconName;
  /** ONE plain sentence: what this is, in words anyone in the Circle understands. */
  sentence: string;
  /** A few short points (a scale, what each option means). */
  bullets?: string[];
  /** A small picture that says it better than words. */
  diagram?: ReactNode;
  /** The how-it-works detail, folded away until asked for. */
  technical?: string;
};

/**
 * A short explainer (DESIGN.md "Info buttons and explainers"): the sheet's icon tile and title,
 * one sentence, an optional short list or diagram, and a "Technical detail" fold, closed at first.
 * Opens at half height and drags up.
 */
export function ExplainSheet({
  open,
  onClose,
  title,
  icon = 'info',
  sentence,
  bullets,
  diagram,
  technical,
}: ExplainContent & { open: boolean; onClose: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [more, setMore] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} title={title} icon={icon} detents={['medium', 'large']}>
      <Text role="body">{sentence}</Text>
      {bullets?.length ? (
        <View style={styles.list} accessibilityRole="list">
          {bullets.map((b) => (
            <View key={b} style={styles.bullet}>
              <View style={styles.dot} />
              <Text role="callout" color="text2">
                {b}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      {diagram ? <View style={styles.diagram}>{diagram}</View> : null}
      {technical ? (
        <View style={styles.fold}>
          <Pressable
            onPress={() => {
              haptics.tick();
              setMore((m) => !m);
            }}
            accessibilityRole="button"
            accessibilityState={{ expanded: more }}
            style={({ pressed }) => [styles.foldButton, pressed && styles.pressed]}>
            <Text role="subheadline" color="tint">
              Technical detail
            </Text>
            <Icon name={more ? 'chevronUp' : 'chevronDown'} size={14} color={colors.tint} weight={2.4} />
          </Pressable>
          {more ? (
            <Text role="footnote" color="text2">
              {technical}
            </Text>
          ) : null}
        </View>
      ) : null}
    </Sheet>
  );
}

/**
 * The info button: a circled "i" in the secondary label colour with a 44/48 target. It opens an
 * ExplainSheet, so a card keeps a one-line caption and the full explanation is one tap away.
 */
export function InfoButton({ topic, ...content }: ExplainContent & { topic: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        onPress={() => {
          haptics.tick();
          setOpen(true);
        }}
        hitSlop={(touch.min - GLYPH_BOX) / 2}
        accessibilityRole="button"
        accessibilityLabel={`About ${topic}`}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
        <Icon name="info" size={20} color={colors.text2} weight={1.75} />
      </Pressable>
      <ExplainSheet open={open} onClose={() => setOpen(false)} {...content} />
    </>
  );
}

/** The button's drawn box; hitSlop grows the target to `touch.min`. */
const GLYPH_BOX = 24;

const useStyles = makeStyles(({ colors }) => ({
  button: { width: GLYPH_BOX, height: GLYPH_BOX, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  list: { gap: space.s2 },
  bullet: { flexDirection: 'row', alignItems: 'flex-start', gap: space.s2, paddingRight: space.s2 },
  dot: { width: 6, height: 6, borderRadius: radius.pill, backgroundColor: colors.text2, marginTop: 8 },
  diagram: { alignItems: 'center', paddingVertical: space.s2 },
  fold: { gap: space.s2, paddingTop: space.s1 },
  foldButton: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s1 + 2,
    alignSelf: 'flex-start',
  },
}));
