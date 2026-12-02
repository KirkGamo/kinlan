import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Platform, Share, View } from 'react-native';

import type { Circle, Role } from '@/api/circles';
import type { Member } from '@/api/overview';
import { useChangeRole, useCreateInvite, useRemoveMember } from '@/api/settings';
import { Button, Card, Icon, Sheet, Text } from '@/components/ui';
import { ROLE_WORD } from '@/features/account/account-sheet';
import { haptics } from '@/haptics';
import { makeStyles, radius, space, useTheme } from '@/theme';

import { InsetGroup, ListRow } from './inset-list';

export const ROLES: { key: Role; label: string }[] = [
  { key: 'viewer', label: 'Viewer' },
  { key: 'admin', label: 'Admin' },
  { key: 'owner', label: 'Owner' },
];

export const ROLE_MEANS: Record<Role, string> = {
  viewer: 'Sees everything, changes nothing.',
  admin: 'Runs checks, names devices and changes alert settings.',
  owner: 'Everything, plus members, invites and deleting the Circle.',
};

/** A role picker as an iOS checklist: each role with what it means, a check on the chosen one. */
function RolePicker({
  header,
  options,
  value,
  disabled,
  onChange,
}: {
  header: string;
  options: { key: Role; label: string }[];
  value: Role;
  disabled?: boolean;
  onChange: (role: Role) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <InsetGroup header={header} inSheet>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <ListRow
            key={o.key}
            title={o.label}
            subtitle={ROLE_MEANS[o.key]}
            chevron={false}
            disabled={disabled}
            onPress={() => {
              if (!on) onChange(o.key);
            }}
            accessibilityLabel={`${o.label}${on ? ', selected' : ''}. ${ROLE_MEANS[o.key]}`}
            end={on ? <Icon name="checkmark" size={20} color={colors.accentInk} weight={2.25} /> : <View style={styles.noCheck} />}
          />
        );
      })}
    </InsetGroup>
  );
}

export function MemberSheet({ circle, member, onClose }: { circle: Circle; member: Member | null; onClose: () => void }) {
  const styles = useStyles();
  const change = useChangeRole(circle.id);
  const remove = useRemoveMember(circle.id);
  const [confirm, setConfirm] = useState(false);
  const close = () => {
    setConfirm(false);
    change.reset();
    remove.reset();
    onClose();
  };
  const role = (change.variables?.role as Role | undefined) ?? member?.role ?? 'viewer';
  return (
    <Sheet
      open={member != null}
      onClose={close}
      title={member?.display_name ?? ''}
      detents={['medium', 'large']}
      meta={
        member ? (
          <Text role="footnote" color="text2" numberOfLines={1}>
            {member.email}
          </Text>
        ) : null
      }>
      {member ? (
        <>
          <RolePicker
            header="Role"
            options={ROLES}
            value={role}
            disabled={change.isPending}
            onChange={(r) => change.mutate({ userId: member.user_id, role: r })}
          />
          {confirm ? (
            <Card style={styles.warn}>
              <Text role="body">{`Remove ${member.display_name} from ${circle.name}? They lose access to every site here.`}</Text>
              <Button label="Remove" variant="destructive" loading={remove.isPending} onPress={() => remove.mutate(member.user_id, { onSuccess: close })} />
              <Button label="Keep them" variant="plain" onPress={() => setConfirm(false)} />
            </Card>
          ) : (
            <Button
              label="Remove from this Circle"
              variant="destructive"
              onPress={() => {
                haptics.reject(); // a destructive step is one tap away
                setConfirm(true);
              }}
            />
          )}
          {change.isError || remove.isError ? (
            <Text role="footnote" color="red" accessibilityRole="alert">
              {(change.error ?? remove.error)?.message}
            </Text>
          ) : null}
        </>
      ) : null}
    </Sheet>
  );
}

/** The text the share menu sends: what to tap, in the app's own words. */
function inviteMessage(circleName: string, code: string) {
  return `Join my KinLAN Circle ${circleName}: open KinLAN, tap Join with an invite code, and type ${code}.`;
}

/** React Native's Share works on Android and iOS; on the web it needs the browser's share API. */
const canShare =
  Platform.OS !== 'web' || (typeof navigator !== 'undefined' && typeof navigator.share === 'function');

export function InviteSheet({ circle, open, onClose }: { circle: Circle; open: boolean; onClose: () => void }) {
  const styles = useStyles();
  const invite = useCreateInvite(circle.id);
  const [role, setRole] = useState<Role>('viewer');
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const code = invite.data?.code;
  const close = () => {
    invite.reset();
    setCopied(false);
    setCopyFailed(false);
    onClose();
  };

  async function copy(text: string) {
    try {
      await Clipboard.setStringAsync(text);
      haptics.confirm();
      setCopyFailed(false);
      setCopied(true);
      setTimeout(() => setCopied(false), 2_000);
    } catch {
      setCopyFailed(true); // the code itself is selectable
    }
  }

  async function share(text: string) {
    try {
      await Share.share({ message: inviteMessage(circle.name, text) });
    } catch {
      await copy(text); // no share menu: copying is the next best thing
    }
  }
  return (
    <Sheet open={open} onClose={close} title="Invite a member" icon="person" detents={['medium', 'large']}>
      {code ? (
        <>
          <Text role="body" color="text2">
            {`Share this code. They open KinLAN, choose “Join with an invite code” and type it. It joins them as ${ROLE_WORD[invite.data!.role].toLowerCase()}.`}
          </Text>
          <View style={styles.code} accessible accessibilityLabel={`Invite code ${code.split('').join(' ')}`}>
            <Text role="largeTitle" tabular selectable>
              {code}
            </Text>
            <Text role="footnote" color="text2">
              Works once and expires in 7 days.
            </Text>
          </View>
          {canShare ? (
            <Button
              label="Share code"
              onPress={() => void share(code)}
              accessibilityHint="Opens your phone's share menu with the code and how to use it"
            />
          ) : null}
          <Button label={copied ? 'Copied' : 'Copy code'} variant={canShare ? 'tinted' : 'filled'} onPress={() => void copy(code)} />
          {copyFailed ? (
            <Text role="footnote" color="text2" accessibilityRole="alert">
              Select the code to copy
            </Text>
          ) : null}
          <Button label="Make another" variant="plain" onPress={() => invite.reset()} />
        </>
      ) : (
        <>
          <RolePicker header="They join as" options={ROLES.filter((r) => r.key !== 'owner')} value={role} onChange={setRole} />
          <Button label="Make an invite code" loading={invite.isPending} onPress={() => invite.mutate(role)} />
          {invite.isError ? (
            <Text role="footnote" color="red" accessibilityRole="alert">
              {invite.error.message}
            </Text>
          ) : null}
        </>
      )}
    </Sheet>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  noCheck: { width: 20 },
  warn: { gap: space.s3, backgroundColor: colors.tertiaryGroupedBackground },
  code: {
    alignItems: 'center',
    gap: space.s1,
    paddingVertical: space.s5,
    backgroundColor: colors.tertiaryGroupedBackground,
    borderRadius: radius.card,
    borderCurve: 'continuous',
  },
}));
