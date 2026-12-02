import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import { useSites, type Circle, type Role, type Site } from '@/api/circles';
import { useMembers, type Member } from '@/api/overview';
import { useRefreshOnFocus } from '@/api/use-refresh-on-focus';
import { canManage, selectCircle, selectSite, useCurrentCircle, useSelectedSite } from '@/api/selection';
import type { AlertKind } from '@/api/alerts';
import { pushSupported, useNotificationSwitches, useUpdateNotificationSwitches, type PushSwitch } from '@/api/push';
import { useMe, useSession } from '@/api/session';
import { useAlertSettings, useDeleteAccount, useRemoveMember } from '@/api/settings';
import { Button, Card, ErrorCard, InfoButton, Loader, Mark, Screen, StatusChip, Text, Wordmark } from '@/components/ui';
import { ROLE_WORD } from '@/features/account/account-sheet';
import { Avatar } from '@/features/account/avatar';
import { mutedUntil } from '@/features/alerts/model';
import { SITE_STATUS, siteStatusLine } from '@/features/overview/site-header';
import { KinSwitch, Thresholds } from '@/features/settings/alert-settings';
import { InsetGroup, ListRow } from '@/features/settings/inset-list';
import { InviteSheet, MemberSheet, ROLE_MEANS } from '@/features/settings/member-sheets';
import { haptics, setHapticsEnabled, useHapticsEnabled } from '@/haptics';
import { makeStyles, radius, size, space } from '@/theme';

/** One Circle has one or more owners, admins and viewers: "you’re a viewer", not "the". */
const YOU_ARE: Record<Role, string> = { owner: 'an owner', admin: 'an admin', viewer: 'a viewer' };

/** The avatar at the start of a member row. */
const MEMBER_AVATAR = 32;

/**
 * Settings, laid out like iOS Settings: your account, then the Circle, its members and invites
 * (owners), its sites, the alert thresholds for the site the tabs show (owners and admins), your
 * own notifications, then sign out and the rest of your account.
 */
export default function SettingsScreen() {
  const styles = useStyles();
  const { circles, circle } = useCurrentCircle();
  if (circles.isPending) {
    return (
      <Screen title="Settings">
        <Card style={styles.center}>
          <Loader label="Loading" slowHint />
        </Card>
      </Screen>
    );
  }
  const version = Constants.expoConfig?.version ?? '';
  return (
    <Screen title="Settings">
      <AccountHeader />
      {circle ? (
        <>
          <InsetGroup
            header="Circle"
            footer={`You’re ${YOU_ARE[circle.role]}.`}
            info={
              <InfoButton
                topic="roles"
                title="Roles in a Circle"
                icon="person"
                sentence={`You’re ${YOU_ARE[circle.role]}. ${ROLE_MEANS[circle.role]}`}
                bullets={[`Owner: ${ROLE_MEANS.owner}`, `Admin: ${ROLE_MEANS.admin}`, `Viewer: ${ROLE_MEANS.viewer}`]}
              />
            }>
            <ListRow title="Name" value={circle.name} />
            <ListRow title="Your role" value={ROLE_WORD[circle.role]} />
          </InsetGroup>
          {/* Keyed by Circle, so switching Circles closes any open sheet and resets the forms. */}
          <MembersSection key={`m-${circle.id}`} circle={circle} />
          <SitesSection key={`s-${circle.id}`} circle={circle} />
          <AlertsSection key={`a-${circle.id}`} circle={circle} />
          <PushSection key={`p-${circle.id}`} circle={circle} />
          {Platform.OS === 'web' ? null : <VibrationSection />}
        </>
      ) : null}
      <AccountSection key={`acc-${circle?.id}`} circle={circle} />
      <InsetGroup header="About">
        <ListRow title="Version" value={version} />
      </InsetGroup>
      {/* The brand sign-off at the foot of Settings (prototype "about"). */}
      <View style={styles.about} accessible accessibilityLabel={`KinLAN, version ${version}`}>
        <Mark width={54} />
        <Wordmark size={26} />
        <Text role="footnote" color="text2">
          {`Your people, your network. · v${version}`}
        </Text>
      </View>
    </Screen>
  );
}

// ---------------------------------------------------------------- account header

/** The iOS Settings account row: your avatar, name and email. */
function AccountHeader() {
  const styles = useStyles();
  const me = useMe();
  return (
    <View style={styles.header}>
      {me.isPending ? (
        <Loader label="Loading your account" />
      ) : me.isError ? (
        <Text role="footnote" color="red">
          {me.error.message}
        </Text>
      ) : (
        <View style={styles.me} accessible accessibilityLabel={`${me.data.display_name}, ${me.data.email}`}>
          <Avatar name={me.data.display_name} me size={60} />
          <View style={styles.meText}>
            <Text role="title3" numberOfLines={2}>
              {me.data.display_name}
            </Text>
            <Text role="subheadline" color="text2" numberOfLines={1}>
              {me.data.email}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

// ---------------------------------------------------------------- members and invites

function MembersSection({ circle }: { circle: Circle }) {
  const styles = useStyles();
  const members = useMembers(circle.id);
  useRefreshOnFocus(members.refetch); // someone may have joined since
  const me = useMe();
  const isOwner = circle.role === 'owner';
  const [picked, setPicked] = useState<Member | null>(null);
  const [inviting, setInviting] = useState(false);

  return (
    <>
      {members.isPending ? (
        <InsetGroup header="Members">
          <View style={styles.loadingRow}>
            <Loader label="Loading members" />
          </View>
        </InsetGroup>
      ) : members.isError ? (
        <ErrorCard message={members.error.message} onRetry={() => void members.refetch()} />
      ) : (
        <InsetGroup
          header={`Members (${members.data.length})`}
          footer={isOwner ? 'Tap someone to change their role' : 'Only an owner can invite people.'}>
          {members.data.map((m) => {
            const mine = m.user_id === me.data?.id;
            const editable = isOwner && !mine;
            return (
              <ListRow
                key={m.user_id}
                lead={<Avatar name={m.display_name} me={mine} size={MEMBER_AVATAR} />}
                leadWidth={MEMBER_AVATAR}
                title={mine ? `${m.display_name} (you)` : m.display_name}
                subtitle={m.email}
                value={ROLE_WORD[m.role]}
                chevron={editable}
                onPress={editable ? () => setPicked(m) : undefined}
                accessibilityLabel={`${m.display_name}${mine ? ' (you)' : ''}, ${ROLE_WORD[m.role]}`}
                accessibilityHint={editable ? 'Change role or remove' : undefined}
              />
            );
          })}
          {isOwner ? <ListRow title="Invite a member" tinted actionIcon="plus" onPress={() => setInviting(true)} /> : null}
        </InsetGroup>
      )}
      <MemberSheet circle={circle} member={picked} onClose={() => setPicked(null)} />
      <InviteSheet circle={circle} open={inviting} onClose={() => setInviting(false)} />
    </>
  );
}

// ---------------------------------------------------------------- sites

function SitesSection({ circle }: { circle: Circle }) {
  const styles = useStyles();
  const sites = useSites(circle.id);
  useRefreshOnFocus(sites.refetch);
  const manage = canManage(circle);
  const add = manage ? (
    <ListRow
      key="add"
      title="Add a site"
      tinted
      actionIcon="plus"
      onPress={() => router.push({ pathname: '/onboarding/new-site', params: { circle: circle.id } })}
    />
  ) : null;
  if (sites.isPending) {
    return (
      <InsetGroup header="Sites">
        <View style={styles.loadingRow}>
          <Loader label="Loading sites" />
        </View>
      </InsetGroup>
    );
  }
  if (sites.isError) return <ErrorCard message={sites.error.message} onRetry={() => void sites.refetch()} />;
  return (
    <InsetGroup
      header="Sites"
      info={
        <InfoButton
          topic="sites"
          title="Sites"
          icon="globe"
          sentence="A site is one network, like your home Wi-Fi or a lab."
          bullets={['Each site needs the agent running on one PC on that network.']}
        />
      }>
      {sites.data.length === 0 ? <ListRow key="none" title="No sites yet" /> : null}
      {sites.data.map((s) => (
        <SiteRow key={s.id} site={s} manage={manage} now={sites.dataUpdatedAt} />
      ))}
      {add}
    </InsetGroup>
  );
}

/** `now` is when the list was fetched, so "last heard from" matches the data it describes. */
function SiteRow({ site, manage, now }: { site: Site; manage: boolean; now: number }) {
  const st = SITE_STATUS[site.status];
  const pair = site.status === 'pending' && manage;
  return (
    <ListRow
      title={site.name}
      subtitle={siteStatusLine(site, now)}
      end={
        pair ? (
          <Text role="subheadline" color="tint" strong>
            Pair the agent
          </Text>
        ) : (
          <StatusChip tone={st.tone} label={st.label} />
        )
      }
      chevron
      onPress={() => {
        if (pair) router.push({ pathname: '/onboarding/pair', params: { site: site.id } });
        else {
          selectSite(site.id);
          router.navigate('/');
        }
      }}
      accessibilityLabel={`${site.name}, ${st.label}. ${pair ? 'Pair the agent' : 'Show on Overview'}`}
    />
  );
}

// ---------------------------------------------------------------- alert thresholds

function AlertsSection({ circle }: { circle: Circle }) {
  const styles = useStyles();
  const sites = useSites(circle.id);
  const site = useSelectedSite(sites.data);
  const settings = useAlertSettings(site?.id);
  if (!site) return null;
  if (settings.isPending) {
    return (
      <InsetGroup header={`Alerts for ${site.name}`}>
        <View style={styles.loadingRow}>
          <Loader label="Loading alert settings" />
        </View>
      </InsetGroup>
    );
  }
  if (settings.isError) return <ErrorCard message={settings.error.message} onRetry={() => void settings.refetch()} />;
  return <Thresholds key={site.id} siteId={site.id} siteName={site.name} value={settings.data} manage={canManage(circle)} />;
}

// ---------------------------------------------------------------- push switches (yours)

/** Each switch: a one-line hint on the row; the full sentence is in the section's info sheet. */
const PUSH_ROWS: { key: PushSwitch; kind: AlertKind; title: string; hint: string; full: string }[] = [
  { key: 'outages', kind: 'internet', title: 'Outages', hint: 'Down, or back online', full: 'A site goes down, or comes back online.' },
  { key: 'new_devices', kind: 'devices', title: 'New devices', hint: 'Someone new joins', full: 'Someone new joins a network, or a member doesn’t recognise a device.' },
  { key: 'security', kind: 'security', title: 'Risky open ports', hint: 'A risky service is open', full: 'A device has a service open that it shouldn’t.' },
  { key: 'performance', kind: 'speed', title: 'Slow internet and lost data', hint: 'Off by default', full: 'Off by default: these stay in the Alerts tab.' },
];

/** Each member's own push switches for this Circle; any role can change their own. */
function PushSection({ circle }: { circle: Circle }) {
  const styles = useStyles();
  const switches = useNotificationSwitches(circle.id);
  const update = useUpdateNotificationSwitches(circle.id);
  if (!pushSupported) {
    return (
      <InsetGroup header="Push notifications">
        <ListRow title="Push needs the Android app" subtitle="On the web, see Overview and Alerts" />
      </InsetGroup>
    );
  }
  if (switches.isPending) {
    return (
      <InsetGroup header="Push notifications">
        <View style={styles.loadingRow}>
          <Loader label="Loading your notification settings" />
        </View>
      </InsetGroup>
    );
  }
  if (switches.isError) return <ErrorCard message={switches.error.message} onRetry={() => void switches.refetch()} />;
  return (
    <>
      <InsetGroup
        header="Push notifications"
        footer="Just for you"
        info={
          <InfoButton
            topic="push notifications"
            title="Push notifications"
            icon="bell"
            sentence="Just you: everyone in the Circle picks their own."
            bullets={PUSH_ROWS.map((r) => `${r.title}: ${r.full}`)}
          />
        }>
        {PUSH_ROWS.flatMap((row) => {
          const until = switches.data.muted_until?.[row.kind];
          const rows = [
            <ListRow
              key={row.key}
              title={row.title}
              subtitle={row.hint}
              end={
                <KinSwitch
                  value={switches.data[row.key]}
                  disabled={update.isPending}
                  onValueChange={(v) => {
                    haptics.toggle(v);
                    update.mutate({ [row.key]: v });
                  }}
                  accessibilityLabel={`Push for ${row.title.toLowerCase()}`}
                />
              }
            />,
          ];
          // A mute from an alert's menu: the alerts still list, the phone stays quiet until then.
          if (until && switches.data[row.key]) {
            rows.push(
              <ListRow
                key={`${row.key}-muted`}
                title={mutedUntil(until)}
                subtitle={`${row.title}: no notifications until then`}
                end={
                  <Text role="body" color="tint">
                    Unmute
                  </Text>
                }
                disabled={update.isPending}
                onPress={() => update.mutate({ unmute: row.kind }, { onSuccess: () => haptics.confirm() })}
                accessibilityLabel={`${row.title}: ${mutedUntil(until)}. Unmute`}
              />,
            );
          }
          return rows;
        })}
      </InsetGroup>
      {update.isError ? (
        <Text role="footnote" color="red" accessibilityRole="alert">
          {update.error.message}
        </Text>
      ) : null}
    </>
  );
}

/** The in-app Vibration switch: saved on this phone, on by default. */
function VibrationSection() {
  const on = useHapticsEnabled();
  return (
    <InsetGroup
      header="Feel"
      footer="Saved on this phone."
      info={
        <InfoButton
          topic="vibration"
          title="Vibration"
          icon="pulse"
          sentence="A light tap when you pick, switch or finish something."
          bullets={['It follows your phone’s touch feedback setting.', 'Alerts and refreshes never vibrate the open app.']}
        />
      }>
      <ListRow
        title="Vibration"
        subtitle="A light tap as you act"
        end={
          <KinSwitch
            value={on}
            onValueChange={(v) => {
              setHapticsEnabled(v);
              haptics.toggle(v); // plays only when turning on: the switch is already off otherwise
            }}
            accessibilityLabel="Vibration"
          />
        }
      />
    </InsetGroup>
  );
}

// ---------------------------------------------------------------- account

function AccountSection({ circle }: { circle: Circle | undefined }) {
  const styles = useStyles();
  const me = useMe();
  const { signOut } = useSession();
  const leave = useRemoveMember(circle?.id ?? '');
  const del = useDeleteAccount();
  const [confirm, setConfirm] = useState<'leave' | 'delete' | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  return (
    <>
      <InsetGroup header="Account">
        <ListRow
          title={signingOut ? 'Signing out…' : 'Sign out'}
          destructive
          disabled={signingOut}
          onPress={() => {
            setSigningOut(true);
            void signOut();
          }}
        />
        {circle && me.data ? (
          <ListRow
            title={`Leave ${circle.name}`}
            destructive
            onPress={() => {
              haptics.reject();
              setConfirm('leave');
            }}
          />
        ) : null}
        <ListRow
          title="Delete account"
          destructive
          onPress={() => {
            haptics.reject();
            setConfirm('delete');
          }}
        />
      </InsetGroup>
      {confirm === 'leave' && circle && me.data ? (
        <Card style={styles.warn}>
          <Text role="body">{`Leave ${circle.name}? You lose access to its sites until someone invites you again.`}</Text>
          <Button
            label="Leave"
            variant="destructive"
            loading={leave.isPending}
            onPress={() =>
              leave.mutate(me.data.id, {
                onSuccess: () => {
                  setConfirm(null);
                  selectCircle('');
                  router.navigate('/');
                },
              })
            }
          />
          <Button label="Stay" variant="plain" onPress={() => setConfirm(null)} />
        </Card>
      ) : null}
      {confirm === 'delete' ? (
        <Card style={styles.warn}>
          <Text role="body">
            Delete your account? This can’t be undone. Circles where you’re the only owner must be handed over or deleted first.
          </Text>
          <Button
            label="Delete my account"
            variant="destructive"
            loading={del.isPending}
            onPress={() => del.mutate(undefined, { onSuccess: () => void signOut() })}
          />
          <Button label="Keep my account" variant="plain" onPress={() => setConfirm(null)} />
        </Card>
      ) : null}
      {leave.isError || del.isError ? (
        <Text role="footnote" color="red" accessibilityRole="alert">
          {(leave.error ?? del.error)?.message}
        </Text>
      ) : null}
    </>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  center: { minHeight: size.loading, alignItems: 'center', justifyContent: 'center' },
  about: { alignItems: 'center', gap: space.s2, paddingTop: space.s8, paddingBottom: space.s2 },
  header: {
    backgroundColor: colors.secondaryGroupedBackground,
    borderRadius: radius.group,
    borderCurve: 'continuous',
    paddingHorizontal: space.s4,
    paddingVertical: space.s3,
    minHeight: 84,
    justifyContent: 'center',
  },
  me: { flexDirection: 'row', alignItems: 'center', gap: space.s3 },
  meText: { flex: 1, gap: 2 },
  loadingRow: { minHeight: size.row * 2, alignItems: 'center', justifyContent: 'center' },
  warn: { gap: space.s3 },
}));
