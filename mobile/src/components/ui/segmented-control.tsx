import { useEffect, useRef, useState } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { haptics } from '@/haptics';
import { makeStyles, motion, radius, space } from '@/theme';

import { Text } from './text';

/** The track is 32 pt (iOS); the touch area reaches the 44/48 minimum through hit slop. */
const TRACK = 32;
const PAD = 2;
const SLOP = { top: 8, bottom: 8 };

/**
 * An iOS segmented control (List | Map, 1h | 24h | 7d | 30d): a grey track and a raised thumb
 * that springs to the selected segment. Reduce Motion: the thumb fades across instead.
 */
export function SegmentedControl<K extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { key: K; label: string }[];
  value: K;
  onChange: (key: K) => void;
  label: string;
}) {
  const styles = useStyles();
  const reduce = useReducedMotion();
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex((o) => o.key === value));
  const segment = width > 0 ? (width - PAD * 2) / options.length : 0;
  const x = useSharedValue(0);
  const fade = useSharedValue(1);

  const placed = useRef(false);
  useEffect(() => {
    const to = index * segment;
    if (!placed.current) {
      // The first measured position is where it starts, not something to animate to.
      if (segment > 0) placed.current = true;
      x.set(to);
    } else if (reduce) {
      x.set(to);
      fade.set(0.4);
      fade.set(withTiming(1, { duration: motion.reducedFade }));
    } else {
      x.set(withSpring(to, motion.spring.snappy));
    }
  }, [index, segment, reduce, x, fade]);

  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }], opacity: fade.get() }));

  return (
    <View
      style={styles.track}
      accessibilityRole="tablist"
      accessibilityLabel={label}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
      {segment > 0 ? <Animated.View style={[styles.thumb, { width: segment }, thumb]} /> : null}
      {options.map((o, i) => {
        const on = o.key === value;
        // The divider between two unselected segments (iOS); hidden next to the thumb.
        const divider = i > 0 && i !== index && i - 1 !== index;
        return (
          <Pressable
            key={o.key}
            onPress={() => {
              if (o.key !== value) haptics.tick();
              onChange(o.key);
            }}
            hitSlop={SLOP}
            accessibilityRole="tab"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on }}
            style={styles.segment}>
            {divider ? <View style={styles.divider} /> : null}
            <Text role="footnote" color="text" strong={on} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  track: {
    flexDirection: 'row',
    height: TRACK,
    padding: PAD,
    borderRadius: radius.segment,
    borderCurve: 'continuous',
    backgroundColor: colors.raised,
    marginVertical: space.s1,
  },
  thumb: {
    position: 'absolute',
    top: PAD,
    left: PAD,
    bottom: PAD,
    borderRadius: radius.segment - 2,
    borderCurve: 'continuous',
    backgroundColor: colors.thumb,
    // The one shadow in the system: the thumb sits on the track (iOS).
    boxShadow: '0 3px 8px rgba(0, 0, 0, 0.12), 0 3px 1px rgba(0, 0, 0, 0.04)',
  },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.s2 },
  divider: { position: 'absolute', left: 0, top: 7, bottom: 7, width: 1, backgroundColor: colors.separator },
}));
