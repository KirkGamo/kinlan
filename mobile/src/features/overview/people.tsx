import { router } from 'expo-router';
import { View } from 'react-native';

import type { Device, Member } from '@/api/overview';
import { useMe } from '@/api/session';
import { Icon, Text } from '@/components/ui';
import { Avatar } from '@/features/account/avatar';
import { makeStyles, radius, size, space, useTheme } from '@/theme';

import { GroupItem, InsetGroup } from './inset-group';

/** Where the hairline starts under an avatar row: past the avatar, at the text. */
const AVATAR_INSET = space.s4 + size.well + space.s3;

/**
 * Your people (brand.md, people-first devices): an inset group with a row per member, their
 * initials, and how many of their devices are online, then the shared devices. A row opens
 * Devices. Avatars never use the status colours.
 */
export function People({
  members,
  devices,
  stale = false,
  end,
}: {
  members: Member[];
  devices: Device[];
  stale?: boolean;
  /** The header's right-hand word ("devices online"). */
  end?: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const me = useMe();
  const meId = me.data?.id;
  // While the agent is offline, online flags are old: show only how many devices each has.
  const count = (list: Device[]) =>
    stale
      ? `${list.length} ${list.length === 1 ? 'device' : 'devices'}`
      : `${list.filter((d) => d.online).length} of ${list.length} online`;
  const owned = devices.filter((d) => d.owner);
  if (owned.length === 0) {
    return (
      <InsetGroup header="Your people" end={end}>
        <View style={styles.empty}>
          <Text role="body" color="text2">
            No devices belong to anyone here yet. Open a device in Devices and say whose it is.
          </Text>
        </View>
      </InsetGroup>
    );
  }
  const shared = devices.filter((d) => !d.owner);
  const open = () => router.navigate('/devices');
  return (
    <InsetGroup header="Your people" end={end} inset={AVATAR_INSET}>
      {members.map((m) => {
        const mine = owned.filter((d) => d.owner?.user_id === m.user_id);
        const sub = mine.length ? count(mine) : 'No devices yet';
        return (
          <GroupItem
            key={m.user_id}
            title={m.display_name}
            subtitle={sub}
            tabular
            start={<Avatar name={m.display_name} me={m.user_id === meId} size={size.well} />}
            onPress={open}
            accessibilityLabel={`${m.display_name}: ${sub}`}
            accessibilityHint="Opens Devices"
          />
        );
      })}
      {shared.length ? (
        <GroupItem
          title="Shared"
          subtitle={count(shared)}
          tabular
          start={
            <View style={styles.shared}>
              <Icon name="devices" size={20} color={colors.text2} />
            </View>
          }
          onPress={open}
          accessibilityLabel={`Shared: ${count(shared)}`}
          accessibilityHint="Opens Devices"
        />
      ) : null}
    </InsetGroup>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  empty: { paddingHorizontal: space.s4, paddingVertical: space.s3 },
  shared: {
    width: size.well,
    height: size.well,
    borderRadius: radius.pill,
    backgroundColor: colors.tertiaryFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
