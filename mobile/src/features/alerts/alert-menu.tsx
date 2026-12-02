import { router } from 'expo-router';
import { View } from 'react-native';

import type { Alert, AlertKind } from '@/api/alerts';
import { useNotificationSwitches, useUpdateNotificationSwitches } from '@/api/push';
import { Sheet, Text } from '@/components/ui';
import { InsetGroup, ListRow } from '@/features/settings/inset-list';
import { haptics } from '@/haptics';
import { makeStyles, space } from '@/theme';

import { KIND_WORD, mutedUntil } from './model';

/** How long "Mute" quiets a kind. */
const MUTE_MS = 24 * 60 * 60 * 1000;

/**
 * An alert's menu: quiet its kind on this member's phone. "Mute … for 24 h" stops the pushes but
 * keeps listing the alerts here; "Turn off … notifications" opens the push switches in Settings.
 * Mutes are per member, like the switches. Android only: the web build has no push.
 */
export function AlertMenu({ alert, circleId, onClose }: { alert: Alert | null; circleId: string; onClose: () => void }) {
  const styles = useStyles();
  const switches = useNotificationSwitches(circleId);
  const update = useUpdateNotificationSwitches(circleId);
  const kind: AlertKind | null = alert?.kind ?? null;
  const word = kind ? KIND_WORD[kind] : '';
  const until = kind ? switches.data?.muted_until[kind] : null;

  return (
    <Sheet open={!!alert && !!kind} onClose={onClose} title={`${word} alerts`} icon="bell">
      <View style={styles.body}>
        <InsetGroup inSheet footer="Alerts still show in this list either way. Only your phone goes quiet; everyone in the Circle picks their own.">
          {until ? (
            <ListRow
              title={mutedUntil(until)}
              end={
                <Text role="subheadline" color="tint" strong>
                  Unmute
                </Text>
              }
              onPress={() => {
                if (!kind) return;
                update.mutate({ unmute: kind }, { onSuccess: () => haptics.confirm() });
              }}
              accessibilityLabel={`${word} notifications: ${mutedUntil(until)}. Unmute`}
            />
          ) : (
            <ListRow
              title={`Mute ${word} alerts for 24 h`}
              tinted
              disabled={update.isPending || switches.isPending}
              onPress={() => {
                if (!kind) return;
                update.mutate(
                  { mute: { kind, until: new Date(Date.now() + MUTE_MS).toISOString() } },
                  {
                    onSuccess: () => {
                      haptics.confirm();
                      onClose();
                    },
                  },
                );
              }}
            />
          )}
          <ListRow
            title={`Turn off ${word} notifications`}
            subtitle="Opens your push switches in Settings"
            chevron
            onPress={() => {
              onClose();
              router.navigate('/settings');
            }}
          />
        </InsetGroup>
        {update.isError ? (
          <Text role="footnote" color="red" accessibilityRole="alert">
            {update.error.message}
          </Text>
        ) : null}
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles(() => ({
  body: { gap: space.s3, paddingBottom: space.s4 },
}));
