import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { Button, Card, Facts, Sheet, StatusChip, Text, type ChipTone } from '@/components/ui';
import { makeStyles, motion, radius, space, useTheme, type Theme } from '@/theme';

import { nextForLight, slowText } from '@/features/diagnose/next-steps';

import { LAYERS, type Light, type LightState } from './model';

/** Each state's light colour and glow (its colour at about a fifth strength), in this appearance. */
function lampColors({ colors, glows }: Theme, state: LightState): { fill: string; glow: string } {
  switch (state) {
    case 'pass':
      return { fill: colors.green, glow: glows.green };
    case 'warn':
      return { fill: colors.orange, glow: glows.orange };
    case 'fail':
      return { fill: colors.red, glow: glows.red };
    default:
      return { fill: colors.unlit, glow: 'transparent' };
  }
}

const WORD: Record<LightState, string> = {
  pass: 'working',
  warn: 'slow',
  fail: 'failing',
  unlit: 'not checked',
};
const CHIP: Record<LightState, { tone: ChipTone; label: string }> = {
  pass: { tone: 'ok', label: 'Working' },
  warn: { tone: 'new', label: 'Slow' },
  fail: { tone: 'down', label: 'Failing' },
  unlit: { tone: 'neutral', label: 'Not checked' },
};

/**
 * The five status lights (direction.md thesis): Agent PC, Router, Internet, DNS, Web. They ignite
 * left to right whenever `igniteKey` changes (opening the screen, switching sites); the failing
 * light breathes. Tap a light for what that layer checks and what its state means.
 */
export function LightStrip({
  lights,
  igniteKey,
  request,
  onDiagnose,
  diagnoseLabel = 'Run diagnose',
}: {
  lights: Light[];
  igniteKey: string;
  /** Open a light's sheet from a link (an outage push); a new `id` opens it again. */
  request?: { id: string; index: number };
  /** Owners and admins get "Run diagnose" in the layer sheet; viewers can open the last result. */
  onDiagnose?: () => void;
  diagnoseLabel?: string;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState<number | null>(null);
  const [handled, setHandled] = useState<string | undefined>(undefined);
  if (request && request.id !== handled) {
    setHandled(request.id);
    setOpen(request.index);
  }
  const layer = open == null ? null : LAYERS[open];
  const light = open == null ? null : lights[open];
  return (
    <Card style={styles.strip}>
      <View style={styles.row} accessibilityRole="list" accessibilityLabel="Network path, tap a light for details">
        {lights.map((l, i) => (
          <Lamp key={`${igniteKey}-${i}`} index={i} light={l} onPress={() => setOpen(i)} />
        ))}
      </View>
      <Sheet
        open={open != null}
        onClose={() => setOpen(null)}
        title={layer?.title ?? ''}
        icon="layers"
        meta={
          layer && light ? (
            <>
              <StatusChip {...CHIP[light.state]} />
              <Text role="footnote" color="text2">
                {layer.layer}
              </Text>
            </>
          ) : null
        }>
        {layer && light ? (
          <>
            <Text role="body" color="text2">
              {layer.what}
            </Text>
            <Facts
              rows={[
                ['Now', light.value],
                ['What it means', meaning(light, open ?? 0)],
                ...(light.state === 'fail' ? [['What to do', nextForLight(open ?? 0)] as [string, string]] : []),
              ]}
            />
            {onDiagnose ? (
              <Button
                label={diagnoseLabel}
                onPress={() => {
                  setOpen(null);
                  onDiagnose();
                }}
              />
            ) : null}
          </>
        ) : null}
      </Sheet>
    </Card>
  );
}

function meaning({ state, value }: Light, index: number): string {
  switch (state) {
    case 'pass':
      return 'Working normally.';
    case 'warn':
      return slowText(value);
    case 'fail':
      return 'This is where your network breaks right now. The checks after it can’t run until it works.';
    default:
      return index >= 3
        ? 'Not checked recently. DNS and secure web are checked each time a diagnose runs.'
        : 'Not checked: the agent isn’t reporting, or an earlier layer failed.';
  }
}

function Lamp({ index, light, onPress }: { index: number; light: Light; onPress: () => void }) {
  const styles = useStyles();
  const lamp = lampColors(useTheme(), light.state);
  const reduce = useReducedMotion();
  const lit = useSharedValue(reduce ? 1 : 0);
  const scale = useSharedValue(1);
  const ring = useSharedValue(0);
  const failing = light.state === 'fail';

  // Ignite once on mount (the parent remounts the lamps to re-run it).
  useEffect(() => {
    if (reduce) return;
    const delay = index * motion.lightStagger;
    lit.value = withDelay(delay, withTiming(1, { duration: 160 }));
    scale.value = withDelay(delay, withSequence(withTiming(1.18, { duration: 110 }), withTiming(1, { duration: 150 })));
  }, [index, lit, scale, reduce]);

  useEffect(() => {
    if (!failing || reduce) {
      cancelAnimation(ring);
      ring.value = failing ? 0.5 : 0;
      return;
    }
    ring.value = withRepeat(withSequence(withTiming(0.7, { duration: 1200 }), withTiming(0.15, { duration: 1200 })), -1);
    return () => cancelAnimation(ring);
  }, [failing, reduce, ring]);

  const dot = useAnimatedStyle(() => ({ opacity: lit.value, transform: [{ scale: scale.value }] }));
  const halo = useAnimatedStyle(() => ({ opacity: ring.value }));
  const unlit = light.state === 'unlit';
  const layer = LAYERS[index];

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${layer.name}: ${light.value}, ${WORD[light.state]}`}
      accessibilityHint="Opens what this layer checks"
      style={({ pressed }) => [styles.lamp, pressed && styles.pressed]}>
      <View style={styles.socket}>
        {failing ? <Animated.View style={[styles.halo, halo]} /> : null}
        <View style={styles.unlit} />
        {unlit ? null : (
          // A real 4-dp ring in the light's colour (the prototype's glow); Android draws no shadow here.
          <Animated.View style={[styles.glow, { backgroundColor: lamp.glow }, dot]}>
            <View style={[styles.dot, { backgroundColor: lamp.fill }]} />
          </Animated.View>
        )}
      </View>
      <Text role="caption1" color="text2" align="center" numberOfLines={1} fit>
        {layer.name}
      </Text>
      <Text role="labelSmall" color={unlit ? 'text2' : 'text'} align="center" numberOfLines={2} tabular>
        {light.value}
      </Text>
    </Pressable>
  );
}

const DOT = 22;

const useStyles = makeStyles(({ colors }) => ({
  strip: { paddingHorizontal: space.s1, paddingVertical: space.s3 },
  row: { flexDirection: 'row' },
  lamp: { flex: 1, alignItems: 'center', gap: space.s1, minHeight: 72, paddingHorizontal: 2, paddingVertical: space.s1, borderRadius: radius.row, borderCurve: 'continuous' },
  pressed: { backgroundColor: colors.highlight },
  socket: { width: DOT + 16, height: DOT + 16, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  unlit: {
    position: 'absolute',
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    backgroundColor: colors.unlit,
    borderWidth: 1.5,
    borderColor: colors.unlitRing,
  },
  // Only status lights glow (brand.md): a soft ring in the light's own colour around the dot.
  glow: {
    width: DOT + 8,
    height: DOT + 8,
    borderRadius: (DOT + 8) / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
  halo: {
    position: 'absolute',
    width: DOT + 14,
    height: DOT + 14,
    borderRadius: (DOT + 14) / 2,
    borderWidth: 3,
    borderColor: colors.red,
  },
}));
