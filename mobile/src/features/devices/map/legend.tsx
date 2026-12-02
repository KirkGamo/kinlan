import { View } from 'react-native';
import Svg, { Circle, G, Line } from 'react-native-svg';

import { decorative, IconGlyph, Text, type IconName } from '@/components/ui';
import { makeStyles, space, useTheme } from '@/theme';

import { PROBLEMS, toneColor, type Tone } from './status';

type Mark = { kind: 'ring'; tone: Tone; icon: IconName; dim?: boolean } | { kind: 'badge'; tone: Tone; icon: IconName } | { kind: 'line'; tone: Tone; thin?: boolean; dashed?: boolean };

/**
 * What the map's colours mean: colour, icon and word together, never colour alone. It lists
 * every colour the map draws; while the agent is offline the map is all grey, and it says so.
 */
export function MapLegend({ stale }: { stale: boolean }) {
  const styles = useStyles();
  const nodes: { mark: Mark; word: string }[] = [
    { mark: { kind: 'ring', tone: 'green', icon: 'checkmark' }, word: 'Online' },
    { mark: { kind: 'ring', tone: 'grey', icon: 'minus', dim: true }, word: 'Offline (faded)' },
    { mark: { kind: 'ring', tone: 'orange', icon: PROBLEMS.new.icon }, word: 'New' },
    { mark: { kind: 'badge', tone: PROBLEMS.reported.tone, icon: PROBLEMS.reported.icon }, word: 'Reported' },
    { mark: { kind: 'badge', tone: PROBLEMS.risky.tone, icon: PROBLEMS.risky.icon }, word: 'Risky port' },
    { mark: { kind: 'badge', tone: PROBLEMS.seen_again.tone, icon: PROBLEMS.seen_again.icon }, word: 'Still on the network' },
  ];
  const links: { mark: Mark; word: string }[] = [
    { mark: { kind: 'line', tone: 'green' }, word: 'Good' },
    { mark: { kind: 'line', tone: 'orange' }, word: 'Slow or losing' },
    { mark: { kind: 'line', tone: 'red', dashed: true }, word: 'No reply' },
    { mark: { kind: 'line', tone: 'grey', thin: true }, word: 'Not measured lately' },
  ];
  return (
    <View style={styles.legend}>
      <View style={styles.items} accessibilityRole="list" accessibilityLabel="Map key: devices">
        {nodes.map((i) => (
          <Item key={i.word} mark={i.mark} word={i.word} />
        ))}
      </View>
      <Text role="caption1" color="text2">
        Links: the router and internet are live; a device’s link shows its ping test for 10 minutes.
      </Text>
      <View style={styles.items} accessibilityRole="list" accessibilityLabel="Map key: links">
        {links.map((i) => (
          <Item key={i.word} mark={i.mark} word={i.word} />
        ))}
      </View>
      {stale ? (
        <Text role="caption1" color="text2">
          The agent is offline, so every ring and link is grey until it reports again.
        </Text>
      ) : null}
    </View>
  );
}

function Item({ mark, word }: { mark: Mark; word: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const c = toneColor(colors, mark.tone);
  return (
    <View style={styles.item} accessible accessibilityLabel={word}>
      <Svg width={22} height={22} viewBox="0 0 22 22" {...decorative}>
        {mark.kind === 'line' ? (
          <Line x1={1} y1={11} x2={21} y2={11} stroke={c} strokeWidth={mark.thin ? 1 : 2.5} strokeDasharray={mark.dashed ? '4 3' : undefined} />
        ) : mark.kind === 'ring' ? (
          <G opacity={mark.dim ? 0.5 : 1}>
            <Circle cx={11} cy={11} r={9} fill={colors.tertiaryGroupedBackground} stroke={c} strokeWidth={2.5} />
            <G transform="translate(5 5) scale(0.5)">
              <IconGlyph name={mark.icon} color={c} weight={3} />
            </G>
          </G>
        ) : (
          <>
            <Circle cx={11} cy={11} r={9} fill={c} />
            <G transform="translate(4.5 4.5) scale(0.54)">
              <IconGlyph name={mark.icon} color={colors.secondaryGroupedBackground} weight={3} />
            </G>
          </>
        )}
      </Svg>
      <Text role="footnote" color="text">
        {word}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  legend: { gap: space.s2 },
  items: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.s4, rowGap: space.s2 },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.s1 + 2 },
}));
