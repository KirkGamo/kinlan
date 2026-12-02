import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import {
  PING_COUNT,
  useCommand,
  useDevice,
  useForgetDevice,
  usePingTests,
  useStartPing,
  useUpdateDevice,
  type DeviceDetail,
  type PingTest,
} from '@/api/devices';
import { useBlockDevice, useReportDevice } from '@/api/checkup';
import type { DeviceType, Member } from '@/api/overview';
import { Button, Chips, Field, Icon, Loader, Sheet, StatusChip, Text } from '@/components/ui';
import { BlockSheet, blockChip } from '@/features/checkup/block-sheet';
import { day, ms } from '@/features/overview/model';
import { haptics } from '@/haptics';
import { radius, size, space, touch, makeStyles, useTheme } from '@/theme';

import { InsetGroup, SectionHeader } from './device-list';
import { DEVICE_ICONS, TYPE_LABEL } from './icons';
import { chip, isPrivateAddress, presence } from './model';
import { PortCheck, portAdvice } from './port-check';

const TYPES = (Object.keys(TYPE_LABEL) as DeviceType[]).map((key) => ({ key, label: TYPE_LABEL[key] }));
/** Above this text size, two buttons side by side wrap their labels, so they stack. */
const STACK_ABOVE_FONT_SCALE = 1.15;
const STACK_BELOW_WIDTH = 400; // two 17-pt labels like "Mark as trusted" don't fit side by side below this
const SHARED = '__shared';
/** A ping reply cell. */
const CELL = 28;

/**
 * Device detail as a bottom sheet (briefs.md section 2). It opens at the medium detent with the
 * name, status, "Whose is this?" and the main actions; dragged up to large it shows the ping
 * result, the facts, earlier ping tests, open ports, and name and type. Any member can report a
 * device they don't recognise; owners and admins get the guided block (steps for the router's
 * block list, then the scans confirm it's gone). KinLAN never blocks a device itself.
 */
export function DeviceSheet({
  deviceId,
  siteId,
  members,
  canManage,
  stale,
  startPing = false,
  onClose,
}: {
  deviceId: string | null;
  siteId: string;
  members: Member[];
  canManage: boolean;
  stale: boolean;
  /** Start a ping test as the sheet opens (a row's quick Ping action). */
  startPing?: boolean;
  onClose: () => void;
}) {
  const styles = useStyles();
  const device = useDevice(deviceId, siteId);
  const d = device.data;
  const st = d ? chip(d, stale) : null;
  // "New" replaces the online state in the list; the sheet says both (critique, #96).
  const here = d && st?.label === 'New' ? presence(d, stale) : null;
  return (
    <Sheet
      open={deviceId != null}
      onClose={onClose}
      detents={['medium', 'large']}
      title={d?.display_name ?? 'Device'}
      icon={d ? DEVICE_ICONS[d.device_type] : undefined}
      meta={
        d && st ? (
          <>
            <StatusChip tone={st.tone} label={st.label} />
            {here ? <StatusChip tone={here.tone} label={here.label} /> : null}
            {d.trusted ? <StatusChip tone="ok" label="Trusted" /> : null}
            <Text role="footnote" color="text2">
              {TYPE_LABEL[d.device_type]}
            </Text>
          </>
        ) : null
      }>
      {deviceId != null && device.isPending ? (
        <View style={styles.center}>
          <Loader label="Loading the device" />
        </View>
      ) : device.isError ? (
        <Text role="body" color="red">
          {device.error.message}
        </Text>
      ) : !d ? null : (
        // Keyed by device, so switching devices resets the rename field and ping state.
        <Body
          key={d.id}
          d={d}
          siteId={siteId}
          members={members}
          canManage={canManage}
          stale={stale}
          startPing={startPing}
          partial={device.isPlaceholderData}
          onForgotten={onClose}
        />
      )}
    </Sheet>
  );
}

function Body({
  d,
  siteId,
  members,
  canManage,
  stale,
  startPing,
  partial,
  onForgotten,
}: {
  d: DeviceDetail;
  siteId: string;
  members: Member[];
  canManage: boolean;
  stale: boolean;
  startPing: boolean;
  /** Drawn from the list row while the detail loads: ports and the last ping test come later. */
  partial: boolean;
  onForgotten: () => void;
}) {
  const styles = useStyles();
  const update = useUpdateDevice(d.id, siteId, members);
  const ping = usePing(d, siteId);
  const { run: runPing } = ping;
  const autoPinged = useRef(false);
  useEffect(() => {
    if (!startPing || autoPinged.current || !canManage || !d.ip || stale) return;
    autoPinged.current = true;
    runPing();
  }, [startPing, canManage, d.ip, stale, runPing]);
  const [name, setName] = useState(d.custom_name ?? '');
  const owners = [
    ...members.map((m) => ({ key: m.user_id, label: m.display_name })),
    { key: SHARED, label: 'Shared' },
  ];
  // No owner means Shared only once someone said so; before that nothing is chosen.
  const whose = d.owner?.user_id ?? (d.owner_set ? SHARED : null);
  const [nameOpen, setNameOpen] = useState(false);
  const risky = d.risky_ports.filter((p) => !p.info).length;
  const portsValue = risky
    ? `${risky} risky ${risky === 1 ? 'service' : 'services'} open`
    : d.risky_ports.length
      ? 'Web admin page open'
      : 'None found in the daily check';
  const portsLoading = partial && d.open_risky_ports > 0;
  const renamed = name.trim() !== (d.custom_name ?? '');
  const win = useWindowDimensions();
  // Stack when the text is enlarged or the phone is narrow, so neither label wraps; follows live.
  const stack = win.fontScale > STACK_ABOVE_FONT_SCALE || win.width < STACK_BELOW_WIDTH;

  return (
    <>
      {/* Medium detent: whose it is and the main actions. */}
      <SectionHeader title="Whose is this?" />
      {canManage ? (
        <>
          <Chips
            label="Whose is this?"
            variant="outline"
            options={owners}
            value={whose}
            disabled={update.isPending}
            // Saying whose it is reviews it, like Trust: otherwise it stays "New" (server: needs_review).
            onChange={(key) => update.mutate({ owner_user_id: key === SHARED ? null : key, trusted: true }, { onSuccess: haptics.confirm })}
          />
          {whose == null ? <Note>Nobody has said yet. Pick a person, or Shared.</Note> : null}
        </>
      ) : (
        <InsetGroup inSheet>
          <FactRow label="Owner" value={d.owner?.display_name ?? (d.owner_set ? 'Shared' : 'Nobody has said yet')} first />
        </InsetGroup>
      )}

      {canManage ? (
        <View style={[styles.actions, stack && styles.actionsStacked]}>
          <View style={[styles.action, stack && styles.actionStacked]}>
            <Button
              label={ping.running ? 'Pinging…' : ping.shown ? 'Ping again' : 'Ping test'}
              variant={d.trusted ? 'filled' : 'tinted'}
              onPress={ping.run}
              loading={ping.running}
              disabled={!d.ip || stale}
            />
          </View>
          {!d.trusted ? (
            <View style={[styles.action, stack && styles.actionStacked]}>
              <Button
                label="Mark as trusted"
                loading={update.isPending && update.variables?.trusted === true}
                onPress={() => update.mutate({ trusted: true }, { onSuccess: haptics.confirm })}
                accessibilityHint="It stops counting as a new device to review"
              />
            </View>
          ) : null}
        </View>
      ) : null}
      {!canManage ? <Note>Only an owner or admin can ping, trust or change whose this is.</Note> : null}
      {canManage && stale ? <Note>Ping tests run from the agent, which is offline right now.</Note> : null}
      {update.isError ? (
        <Text role="footnote" color="red" accessibilityRole="alert">
          {update.error.message}
        </Text>
      ) : null}

      <Unrecognised d={d} siteId={siteId} canManage={canManage} />

      {/* Large detent: the ping result, the facts, history, ports, name and type. */}
      <PingResult d={d} ping={ping} />

      <SectionHeader title="Details" />
      <InsetGroup inSheet>
        <FactRow label="IP address" value={d.ip ?? 'Unknown'} first />
        <FactRow label="Hardware address" value={d.mac} />
        <FactRow label="Manufacturer" value={d.vendor ?? 'Unknown'} />
        <FactRow label="First seen" value={day(d.first_seen_at)} />
        <FactRow label="Last seen" value={d.online && !stale ? 'Now' : day(d.last_seen_at)} />
      </InsetGroup>
      {d.is_agent ? <Note>This is the agent PC: it runs the KinLAN agent, and every check and ping test starts here.</Note> : null}
      {isPrivateAddress(d.mac) ? (
        <Note>Private address: this phone or laptop hides its real hardware address, so its maker can’t be named.</Note>
      ) : null}
      {d.has_aliases ? <Note>Uses a private address that changes; KinLAN recognises it by its name.</Note> : null}

      <PingHistory deviceId={d.id} running={ping.running} />

      {canManage || d.risky_ports.length ? (
        <>
          <SectionHeader
            title="Open ports"
            end={
              <Text role="footnote" color="text2">
                {portsLoading ? 'Loading…' : portsValue}
              </Text>
            }
          />
          {portsLoading ? (
            <Loader label="Loading open ports" />
          ) : d.risky_ports.length ? (
            <InsetGroup inSheet>
              {d.risky_ports.map((p, i) => (
                <View key={p.port} style={styles.port}>
                  {/* A web admin page is information, not a warning (server app/ports.py). */}
                  <StatusChip tone={p.info ? 'neutral' : 'new'} label={p.info ? `Web admin page · port ${p.port}` : `${p.service} · port ${p.port}`} />
                  <Text role="subheadline" color="text2">
                    {portAdvice(p.port, p.service)}
                  </Text>
                  {i === 0 ? null : <View style={styles.hairline} />}
                </View>
              ))}
            </InsetGroup>
          ) : null}
          {canManage ? (
            <PortCheck
              siteId={siteId}
              deviceId={d.id}
              disabled={!d.ip || stale}
              why={stale ? 'Port checks run from the agent, which is offline right now.' : !d.ip ? 'This device has no known address yet.' : undefined}
            />
          ) : null}
        </>
      ) : null}

      {canManage ? (
        <Fold
          title="Name and type"
          value={`${TYPE_LABEL[d.device_type]} · ${d.custom_name ? 'renamed in KinLAN' : 'the name it reports'}`}
          open={nameOpen}
          onToggle={() => setNameOpen(!nameOpen)}>
          <Field
            label="Name"
            surface="card"
            value={name}
            onChangeText={setName}
            placeholder={d.hostname ?? d.vendor ?? 'Living room TV'}
            autoCapitalize="words"
            returnKeyType="done"
            onSubmitEditing={() => renamed && update.mutate({ custom_name: name.trim() || null })}
            hint="Leave empty to use the name the device reports."
          />
          {renamed ? (
            <Button label="Save name" variant="tinted" loading={update.isPending} onPress={() => update.mutate({ custom_name: name.trim() || null })} />
          ) : null}
          <Chips
            label="Device type"
            options={TYPES}
            value={d.device_type}
            disabled={update.isPending}
            onChange={(key) => update.mutate({ device_type: key })}
          />
        </Fold>
      ) : null}

      {/* The quiet action, as plain text: trust can be given back, so it isn't destructive. */}
      {canManage && d.trusted ? (
        <Button
          label="Stop trusting this device"
          variant="plain"
          loading={update.isPending && update.variables?.trusted === false}
          onPress={() => update.mutate({ trusted: false })}
          accessibilityHint="It counts as a new device to review again"
        />
      ) : null}

      {canManage ? <Forget d={d} siteId={siteId} onForgotten={onForgotten} /> : null}
    </>
  );
}

/**
 * Forget this device (owners and admins): KinLAN deletes it and its history and resolves its
 * alerts. Destructive, so it asks first, inline (the Settings pattern).
 */
function Forget({ d, siteId, onForgotten }: { d: DeviceDetail; siteId: string; onForgotten: () => void }) {
  const styles = useStyles();
  const forget = useForgetDevice(d.id, siteId);
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button
        label="Forget this device"
        variant="destructive"
        onPress={() => {
          haptics.reject();
          setAsking(true);
        }}
        accessibilityHint="Asks first. KinLAN deletes it and its history"
      />
    );
  }
  return (
    <View style={styles.confirm}>
      <Text role="body">{`KinLAN forgets ${d.display_name} and its history. If it comes back it shows up as new.`}</Text>
      <Button
        label="Forget"
        variant="destructive"
        loading={forget.isPending}
        onPress={() =>
          forget.mutate(undefined, {
            onSuccess: () => {
              haptics.confirm();
              onForgotten();
            },
            onError: haptics.reject,
          })
        }
      />
      <Button label="Keep it" variant="plain" onPress={() => setAsking(false)} />
      {forget.isError ? (
        <Text role="footnote" color="red" accessibilityRole="alert">
          {forget.error.message}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * "I don't recognise this" (any member, on devices that aren't trusted) and the guided block
 * (owners and admins, on reported or untrusted devices). The block happens on the router; KinLAN
 * shows where it stands: Blocking… until two scans pass without it, then Blocked, confirmed, or
 * Still on the network if it comes back.
 */
function Unrecognised({ d, siteId, canManage }: { d: DeviceDetail; siteId: string; canManage: boolean }) {
  const styles = useStyles();
  const report = useReportDevice(d.id, siteId);
  const block = useBlockDevice(d.id, siteId);
  const [blockOpen, setBlockOpen] = useState(false);
  const chip = blockChip(d.block_state);
  const canReport = !d.trusted && !d.reported_at;
  const canBlock = canManage && d.block_state === 'none' && (!!d.reported_at || !d.trusted);
  if (!canReport && !canBlock && !chip && !d.reported_by_name) return null;
  return (
    <>
      {d.reported_by_name ? <Note>{`Reported by ${d.reported_by_name}: they don’t recognise it.`}</Note> : null}
      {chip ? (
        <View style={styles.blockState} accessibilityLiveRegion="polite">
          <StatusChip tone={chip.tone} label={chip.label} />
          <View style={styles.factValue}>
            <Text role="footnote" color="text2">
              {d.block_state === 'blocking'
                ? 'Waiting for two scans without it.'
                : d.block_state === 'confirmed'
                  ? 'The scans haven’t seen it since you blocked it on the router.'
                  : 'It was seen after you blocked it on the router.'}
            </Text>
          </View>
        </View>
      ) : null}
      {canManage && d.block_state === 'seen_again' ? (
        <Button label="Try the steps again" variant="tinted" onPress={() => setBlockOpen(true)} />
      ) : null}
      {canManage && chip ? (
        <Button
          label="Undo"
          variant="plain"
          loading={block.isPending}
          onPress={() => block.mutate(false)}
          accessibilityHint="Clears “I’ve blocked it”. To let the device back on, remove it from the router’s block list too."
        />
      ) : null}
      {canBlock ? (
        <Button
          label="Block this device"
          variant="tinted"
          onPress={() => setBlockOpen(true)}
          accessibilityHint="Shows how to block it on your router, then KinLAN confirms it’s gone"
        />
      ) : null}
      {canReport ? (
        // The quiet action: it alerts the owners and admins, so it stays plain text.
        <Button
          label="I don’t recognise this"
          variant="plain"
          loading={report.isPending}
          onPress={() => report.mutate(undefined, { onSuccess: haptics.confirm, onError: haptics.reject })}
          accessibilityHint="Tells this Circle’s owners and admins, so they can find out whose it is or block it on the router"
        />
      ) : null}
      {report.isError || block.isError ? (
        <Text role="footnote" color="red" accessibilityRole="alert">
          {(report.error ?? block.error)?.message}
        </Text>
      ) : null}
      <BlockSheet deviceId={blockOpen ? d.id : null} siteId={siteId} canManage={canManage} onClose={() => setBlockOpen(false)} />
    </>
  );
}

/** A sentence under a group, in the footer style. */
function Note({ children }: { children: string }) {
  const styles = useStyles();
  return (
    <View style={styles.note}>
      <Text role="footnote" color="text2">
        {children}
      </Text>
    </View>
  );
}

/** A fact as a grouped row: the label on the left, the value on the right (selectable, tabular). */
function FactRow({ label, value, first }: { label: string; value: string; first?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.fact}>
      <Text role="body">{label}</Text>
      <View style={styles.factValue}>
        <Text role="body" color="text2" align="right" tabular selectable>
          {value}
        </Text>
      </View>
      {first ? null : <View style={styles.hairline} />}
    </View>
  );
}

/**
 * A section that rarely needs changing, folded to one grouped row with its current value; opens in
 * place. (Critique, #96: the sheet asked for everything at once.)
 */
function Fold({
  title,
  value,
  open,
  onToggle,
  children,
}: {
  title: string;
  value: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.fold}>
      <InsetGroup inSheet>
        <Pressable
          onPress={onToggle}
          accessibilityRole="button"
          accessibilityLabel={`${title}: ${value}`}
          accessibilityState={{ expanded: open }}
          style={({ pressed }) => [styles.foldHead, pressed && styles.foldPressed]}>
          <View style={styles.foldText}>
            <Text role="body">{title}</Text>
            <Text role="footnote" color="text2">
              {value}
            </Text>
          </View>
          <Icon name="chevronDown" size={16} color={colors.tertiaryLabel} weight={2.25} style={open ? styles.flip : undefined} />
        </Pressable>
      </InsetGroup>
      {open ? <View style={styles.foldBody}>{children}</View> : null}
    </View>
  );
}

/** A ping test from the agent: start it, then poll the command until it finishes. */
function usePing(d: DeviceDetail, siteId: string) {
  const start = useStartPing(siteId, d.id);
  const [commandId, setCommandId] = useState<string | null>(null);
  const cmd = useCommand(commandId);
  const status = cmd.data?.status;
  const running = start.isPending || (commandId != null && (status == null || status === 'pending' || status === 'running'));
  const result = status === 'done' ? (cmd.data?.result as Partial<PingTest> | null) : null;
  const shown: Partial<PingTest> | null = result ?? (commandId ? null : d.last_ping_test);
  const run = () => start.mutate(undefined, { onSuccess: (c) => setCommandId(c.id), onError: haptics.reject });
  // The result of a ping the user started: confirm on replies, reject on none or no result.
  const finished = status === 'done' || status === 'expired' || status === 'failed';
  const received = result?.received;
  useEffect(() => {
    if (!commandId || !finished) return;
    if (status === 'done' && received) haptics.confirm();
    else haptics.reject();
  }, [commandId, finished, status, received]);
  return { run, running, status, result, shown, error: start.isError ? start.error.message : null };
}

/**
 * The ping test: five reply cells and a plain verdict, then the numbers (average, max, loss) as
 * grouped rows; hidden until there is one.
 */
function PingResult({ d, ping }: { d: DeviceDetail; ping: ReturnType<typeof usePing> }) {
  const styles = useStyles();
  const { running, status, shown, result, error } = ping;
  if (!running && !shown && status !== 'expired' && status !== 'failed' && !error) return null;
  const when = !running && !result && d.last_ping_test ? day(d.last_ping_test.ts) : null;
  return (
    <>
      <SectionHeader
        title="Ping test"
        end={
          when ? (
            <Text role="footnote" color="text2" tabular>
              {when}
            </Text>
          ) : undefined
        }
      />
      <InsetGroup inSheet>
        <View style={styles.ping} accessibilityLiveRegion="polite">
          <Cells sent={shown?.sent ?? PING_COUNT} received={running ? undefined : shown?.received} running={running} />
          {running ? (
            <Text role="body" color="text2">{`Sending ${PING_COUNT} pings from the agent…`}</Text>
          ) : status === 'expired' || status === 'failed' ? (
            <Text role="body" color="orange">
              {status === 'expired'
                ? 'The agent didn’t pick this up. Is the agent PC on?'
                : 'The ping test didn’t finish. Try again in a moment.'}
            </Text>
          ) : shown ? (
            <Text role="headline">{verdict(d.display_name, shown)}</Text>
          ) : null}
          {error ? (
            <Text role="footnote" color="red" accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
        </View>
        {!running && shown && status !== 'expired' && status !== 'failed' ? (
          <>
            <FactRow label="Replies" value={`${shown.received} of ${shown.sent}`} />
            <FactRow label="Average" value={ms(shown.avg_ms)} />
            <FactRow label="Max" value={ms(shown.max_ms)} />
            <FactRow label="Loss" value={`${Math.round(shown.loss_pct ?? 0)}%`} />
          </>
        ) : null}
      </InsetGroup>
    </>
  );
}

/** Five reply cells: green for a reply, red for a lost echo, unlit while waiting. */
function Cells({ sent, received, running }: { sent: number; received: number | undefined; running: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.cells} accessible accessibilityLabel={running ? 'Ping running' : received != null ? `${received} of ${sent} replies` : 'No result yet'}>
      {Array.from({ length: sent }, (_, i) => {
        const state = running || received == null ? 'wait' : i < received ? 'ok' : 'lost';
        // A glyph in every answered cell, so a reply and a loss differ by more than colour.
        return (
          <View key={i} style={[styles.cell, state === 'ok' && styles.cellOk, state === 'lost' && styles.cellLost]}>
            {state === 'ok' ? <Icon name="checkmark" size={15} color={colors.onGreen} weight={2.75} /> : null}
            {state === 'lost' ? <Icon name="xmark" size={13} color={colors.onRed} weight={2.75} /> : null}
          </View>
        );
      })}
      {running ? <Loader label="Pinging" /> : null}
    </View>
  );
}

function verdict(name: string, t: Partial<PingTest>): string {
  if (!t.received) return `${name} isn’t answering`;
  if ((t.loss_pct ?? 0) > 0 || (t.jitter_ms ?? 0) > 30) return 'Answers, but some replies were slow or lost. Move it closer to the router or restart it.';
  return 'Responds well';
}

/**
 * Earlier ping tests (plan, Section 6.2: ping history): the tests before the one shown above,
 * one grouped row each with when, how many replies came back, the average and the loss.
 */
function PingHistory({ deviceId, running }: { deviceId: string; running: boolean }) {
  const styles = useStyles();
  const tests = usePingTests(deviceId);
  const { refetch } = tests;
  // A finished test becomes history: refresh once the running one is done.
  const wasRunning = useRef(running);
  useEffect(() => {
    if (wasRunning.current && !running) void refetch();
    wasRunning.current = running;
  }, [running, refetch]);

  // The newest test is the one shown above (a test just run, or the last one), so history starts
  // with the one before it. (Matching by id missed a test just run: the device's own record of
  // its last test only refreshes later.)
  const earlier = (tests.data?.pages.flatMap((p) => p.items) ?? []).slice(1);
  if (!earlier.length) return null;
  return (
    <>
      <SectionHeader title="Earlier ping tests" />
      <InsetGroup inSheet>
        {earlier.map((t, i) => (
          <View
            key={t.id}
            style={styles.fact}
            accessible
            accessibilityLabel={`${day(t.ts)}: ${t.received} of ${t.sent} replies, average ${ms(t.avg_ms)}, ${Math.round(t.loss_pct)}% lost`}>
            <Text role="body" tabular>
              {day(t.ts)}
            </Text>
            <View style={styles.factValue}>
              <Text role="body" color="text2" align="right" tabular>
                {`${t.received}/${t.sent} · ${ms(t.avg_ms)} · ${Math.round(t.loss_pct)}% lost`}
              </Text>
            </View>
            {i === 0 ? null : <View style={styles.hairline} />}
          </View>
        ))}
      </InsetGroup>
      {tests.hasNextPage ? (
        <Button label="Show more" variant="plain" loading={tests.isFetchingNextPage} onPress={() => void tests.fetchNextPage()} />
      ) : null}
    </>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  center: { minHeight: size.loading, alignItems: 'center', justifyContent: 'center' },
  note: { paddingHorizontal: space.s4 },
  confirm: {
    gap: space.s2,
    padding: space.s4,
    backgroundColor: colors.tertiaryGroupedBackground,
    borderRadius: radius.group,
    borderCurve: 'continuous',
  },
  actions: { flexDirection: 'row', gap: space.s2, marginTop: space.s1 },
  actionsStacked: { flexDirection: 'column' },
  action: { flex: 1 },
  // Not `flex: 0`: on the web that collapses each wrapper to zero height and the buttons overlap.
  actionStacked: { flexGrow: 0, flexShrink: 0, flexBasis: 'auto' },
  fact: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s4,
    paddingHorizontal: space.s4,
    paddingVertical: space.s2 + 2,
  },
  factValue: { flex: 1 },
  blockState: { flexDirection: 'row', alignItems: 'center', gap: space.s3, paddingHorizontal: space.s4 },
  hairline: {
    position: 'absolute',
    top: 0,
    left: space.s4,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.separator,
  },
  ping: { gap: space.s3, padding: space.s4 },
  cells: { flexDirection: 'row', alignItems: 'center', gap: space.s2 },
  cell: {
    width: CELL,
    height: CELL,
    borderRadius: radius.small,
    borderCurve: 'continuous',
    backgroundColor: colors.unlit,
    borderWidth: 1.5,
    borderColor: colors.unlitRing,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellOk: { backgroundColor: colors.green, borderColor: colors.green },
  cellLost: { backgroundColor: colors.red, borderColor: colors.red },
  port: { gap: space.s2, padding: space.s4 },
  fold: { gap: space.s3, marginTop: space.s4 },
  foldHead: { minHeight: touch.min, flexDirection: 'row', alignItems: 'center', gap: space.s3, paddingHorizontal: space.s4, paddingVertical: space.s2 + 2 },
  foldPressed: { backgroundColor: colors.highlight },
  foldText: { flex: 1, gap: 1 },
  foldBody: { gap: space.s3 },
  flip: { transform: [{ rotate: '180deg' }] },
}));
