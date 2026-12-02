import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable } from 'react-native';

import type { Role } from '@/api/circles';
import { selectCircle, useCurrentCircle } from '@/api/selection';
import { useMe, useSession } from '@/api/session';
import { Icon, Loader, Sheet, Text } from '@/components/ui';
import { Checkmark, GroupItem, InsetGroup } from '@/features/overview/inset-group';
import { makeStyles, touch, useTheme } from '@/theme';

import { Avatar } from './avatar';

export const ROLE_WORD: Record<Role, string> = { owner: 'Owner', admin: 'Admin', viewer: 'Viewer' };

/**
 * The avatar at the top right of the four tabs and its account sheet (briefs.md interaction
 * model), as an iOS grouped sheet: you, your role here, Your Circles to switch between (a
 * checkmark on the one showing), Account settings, and Sign out in red. It opens at half height
 * and drags up. Switching a Circle returns to Overview.
 */
export function AccountButton() {
  const styles = useStyles();
  const { colors } = useTheme();
  const me = useMe();
  const { circles, circle } = useCurrentCircle();
  const { signOut } = useSession();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const name = me.data?.display_name ?? '';

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Account: ${name}`}
        accessibilityHint="Your Circles, account settings and sign out"
        hitSlop={(touch.min - 40) / 2}
        style={({ pressed }) => [pressed && styles.pressed]}>
        <Avatar name={name || '?'} me size={40} />
      </Pressable>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={name || 'Account'}
        detents={['medium', 'large']}
        meta={
          me.data ? (
            <Text role="footnote" color="text2">
              {`${me.data.email}${circle ? ` · ${ROLE_WORD[circle.role]} in ${circle.name}` : ''}`}
            </Text>
          ) : null
        }>
        <InsetGroup header="Your Circles" onSheet>
          {(circles.data ?? []).map((c) => {
            const current = c.id === circle?.id;
            return (
              <GroupItem
                key={c.id}
                title={c.name}
                subtitle={`${ROLE_WORD[c.role]} · ${c.member_count} ${c.member_count === 1 ? 'member' : 'members'} · ${c.site_count} ${c.site_count === 1 ? 'site' : 'sites'}`}
                tabular
                end={<Checkmark on={current} />}
                chevron={false}
                onPress={() => {
                  setOpen(false);
                  if (!current) {
                    selectCircle(c.id);
                    router.navigate('/');
                  }
                }}
                accessibilityRole="radio"
                accessibilityState={{ checked: current }}
                accessibilityLabel={`${c.name}, ${ROLE_WORD[c.role]}, ${c.site_count} ${c.site_count === 1 ? 'site' : 'sites'}`}
              />
            );
          })}
          <GroupItem
            title="Create or join another Circle"
            start={<Icon name="plus" size={20} color={colors.accentInk} weight={2.2} />}
            chevron={false}
            onPress={() => {
              setOpen(false);
              router.push('/onboarding');
            }}
          />
        </InsetGroup>
        <InsetGroup onSheet>
          <GroupItem
            title="Account settings"
            onPress={() => {
              setOpen(false);
              router.navigate('/settings');
            }}
          />
        </InsetGroup>
        <InsetGroup onSheet>
          <GroupItem
            title="Sign out"
            titleColor="red"
            chevron={false}
            end={leaving ? <Loader label="Sign out…" color={colors.red} /> : undefined}
            accessibilityState={{ busy: leaving }}
            onPress={() => {
              if (leaving) return;
              setLeaving(true);
              void signOut();
            }}
          />
        </InsetGroup>
      </Sheet>
    </>
  );
}

const useStyles = makeStyles(() => ({
  pressed: { opacity: 0.75 },
}));
