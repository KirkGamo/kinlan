import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { Device, Member } from '@/api/overview';
import { useUpdateDevice } from '@/api/devices';
import { Button, Field, Icon, Sheet, StatusChip, Text, type IconName } from '@/components/ui';
import { haptics } from '@/haptics';
import { space, touch, makeStyles, useTheme } from '@/theme';

import { InsetGroup } from './device-list';

import { DEVICE_ICONS, TYPE_LABEL } from './icons';
import { chip } from './model';

/**
 * Quick actions for a device row (long-press, or the row's TalkBack actions): ping it, trust it,
 * rename it, or open its details. Every action is also in the device sheet; this only saves taps.
 */
export function DeviceActions({
  device,
  siteId,
  members,
  stale,
  rename,
  onClose,
  onPing,
  onOpen,
}: {
  device: Device | null;
  siteId: string;
  members: Member[];
  stale: boolean;
  /** Open straight on the rename form (the row's Rename action for TalkBack). */
  rename: boolean;
  onClose: () => void;
  onPing: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const d = device;
  const st = d ? chip(d, stale) : null;
  return (
    <Sheet
      open={d != null}
      onClose={onClose}
      title={d?.display_name ?? 'Device'}
      icon={d ? DEVICE_ICONS[d.device_type] : undefined}
      meta={
        d && st ? (
          <>
            <StatusChip tone={st.tone} label={st.label} />
            <Text role="footnote" color="text2">
              {TYPE_LABEL[d.device_type]}
            </Text>
          </>
        ) : null
      }>
      {d ? (
        <Actions
          key={`${d.id}-${rename}`}
          d={d}
          siteId={siteId}
          members={members}
          stale={stale}
          startRenaming={rename}
          onClose={onClose}
          onPing={onPing}
          onOpen={onOpen}
        />
      ) : null}
    </Sheet>
  );
}

function Actions({
  d,
  siteId,
  members,
  stale,
  startRenaming,
  onClose,
  onPing,
  onOpen,
}: {
  d: Device;
  siteId: string;
  members: Member[];
  stale: boolean;
  startRenaming: boolean;
  onClose: () => void;
  onPing: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const styles = useStyles();
  const update = useUpdateDevice(d.id, siteId, members);
  const [renaming, setRenaming] = useState(startRenaming);
  const [name, setName] = useState(d.custom_name ?? '');

  if (renaming) {
    const save = () =>
      update.mutate(
        { custom_name: name.trim() || null },
        {
          onSuccess: () => {
            haptics.confirm();
            onClose();
          },
          onError: haptics.reject,
        },
      );
    return (
      <>
        <Field
          label="Name"
          surface="card"
          value={name}
          onChangeText={setName}
          placeholder={d.hostname ?? d.vendor ?? 'Living room TV'}
          autoCapitalize="words"
          autoFocus
          returnKeyType="done"
          onSubmitEditing={save}
          hint="Leave empty to use the name the device reports."
        />
        <Button label="Save name" onPress={save} loading={update.isPending} />
        {update.isError ? (
          <Text role="footnote" color="red" accessibilityRole="alert">
            {update.error.message}
          </Text>
        ) : null}
      </>
    );
  }

  const canPing = !!d.ip && !stale;
  return (
    <View style={styles.list}>
      <InsetGroup inSheet>
        <Action
          first
          icon="pulse"
          title="Ping test"
          hint={canPing ? 'Five pings from the agent PC.' : stale ? 'The agent is offline.' : 'No IP address yet.'}
          disabled={!canPing}
          onPress={() => onPing(d.id)}
        />
        {d.trusted ? null : (
          <Action
            icon="checkmark"
            title="Mark as trusted"
            hint="It stops counting as a new device to review."
            onPress={() =>
              update.mutate(
                { trusted: true },
                {
                  onSuccess: () => {
                    haptics.confirm();
                    onClose();
                  },
                  onError: haptics.reject,
                },
              )
            }
          />
        )}
        <Action icon="doc" title="Rename" hint="Give it a name everyone recognises." onPress={() => setRenaming(true)} />
        <Action icon="layers" title="Open details" hint="Whose it is, its addresses and open ports." onPress={() => onOpen(d.id)} />
      </InsetGroup>
      {update.isError ? (
        <Text role="footnote" color="red" accessibilityRole="alert">
          {update.error.message}
        </Text>
      ) : null}
    </View>
  );
}

/** One quick action as a grouped row: a tinted glyph, the action, a line on what it does. */
function Action({
  icon,
  title,
  hint,
  disabled,
  first,
  onPress,
}: {
  icon: IconName;
  title: string;
  hint: string;
  disabled?: boolean;
  first?: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={hint}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.action, pressed && styles.pressed, disabled && styles.disabled]}>
      <Icon name={icon} size={20} color={colors.accentInk} weight={1.75} />
      <View style={styles.text}>
        <Text role="body">{title}</Text>
        <Text role="footnote" color="text2">
          {hint}
        </Text>
      </View>
      <Icon name="chevronRight" size={14} color={colors.tertiaryLabel} weight={2.25} />
      {first ? null : <View style={styles.hairline} />}
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  list: { gap: space.s2 },
  action: {
    minHeight: touch.min + 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s3,
    paddingVertical: space.s2 + 2,
    paddingHorizontal: space.s4,
  },
  text: { flex: 1, gap: 1 },
  pressed: { backgroundColor: colors.highlight },
  disabled: { opacity: 0.5 },
  hairline: {
    position: 'absolute',
    top: 0,
    right: 0,
    left: space.s4 + 20 + space.s3,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.separator,
  },
}));
