import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import {
  PING_COUNT,
  useCommand,
  useDevice,
  usePingTests,
  useStartPing,
  useUpdateDevice,
  type DeviceDetail,
  type PingTest,
} from '@/api/devices';
import type { DeviceType, Member } from '@/api/overview';
import { Button, Chips, Facts, Icon, Loader, Sheet, StatusChip, Text, TextField } from '@/components/ui';
import { day, ms } from '@/features/overview/model';
import { haptics } from '@/haptics';
import { radius, size, space, touch, makeStyles, useTheme } from '@/theme';

import { DEVICE_ICONS, TYPE_LABEL } from './icons';
import { chip, isPrivateAddress, presence } from './model';
import { PortCheck, portAdvice } from './port-check';

const TYPES = (Object.keys(TYPE_LABEL) as DeviceType[]).map((key) => ({ key, label: TYPE_LABEL[key] }));
/** Above this text size, two buttons side by side wrap their labels, so they stack. */
const STACK_ABOVE_FONT_SCALE = 1.15;
const SHARED = '__shared';

/**
 * Device detail as a bottom sheet (briefs.md section 2): identity, whose it is, and for owners
 * and admins rename, type, trust and a ping test. KinLAN can't block devices, so it never offers to.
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
      title={d?.display_name ?? 'Device'}
      icon={d ? DEVICE_ICONS[d.device_type] : undefined}
      meta={
        d && st ? (
          <>
            <StatusChip tone={st.tone} label={st.label} />
            {here ? <StatusChip tone={here.tone} label={here.label} /> : null}
            {d.trusted ? <StatusChip tone="ok" label="Trusted" /> : null}
            <Text role="bodySmall" color="text2">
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
        <Body key={d.id} d={d} siteId={siteId} members={members} canManage={canManage} stale={stale} startPing={startPing} partial={device.isPlaceholderData} />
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
}: {
  d: DeviceDetail;
  siteId: string;
  members: Member[];
  canManage: boolean;
  stale: boolean;
  startPing: boolean;
  /** Drawn from the list row while the detail loads: ports and the last ping test come later. */
  partial: boolean;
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
  const [portsOpen, setPortsOpen] = useState(d.risky_ports.some((p) => !p.info));
  const [nameOpen, setNameOpen] = useState(false);
  const risky = d.risky_ports.filter((p) => !p.info).length;
  const portsValue = risky
    ? `${risky} risky ${risky === 1 ? 'service' : 'services'} open`
    : d.risky_ports.length
      ? 'Web admin page open'
      : 'None found in the daily check';
  const renamed = name.trim() !== (d.custom_name ?? '');
  const stack = useWindowDimensions().fontScale > STACK_ABOVE_FONT_SCALE; // follows the setting live

  return (
    <>
      {d.is_agent ? (
        <Text role="bodySmall" color="text2">
          This is the agent PC: it runs the KinLAN agent, and every check and ping test starts here.
        </Text>
      ) : null}
      {isPrivateAddress(d.mac) ? (
        <Text role="bodySmall" color="text2">
          Private address: this phone or laptop hides its real hardware address, so its maker can’t be named.
        </Text>
      ) : null}

      <Facts
        rows={[
          ['Manufacturer', d.vendor ?? 'Unknown'],
          ['IP address', d.ip ?? 'Unknown'],
          ['Hardware address', d.mac],
          ['First seen', day(d.first_seen_at)],
          ['Last seen', d.online && !stale ? 'Now' : day(d.last_seen_at)],
        ]}
      />

      <Text role="silk" color="text2">
        Whose is this?
      </Text>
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
          {whose == null ? (
            <Text role="bodySmall" color="text2">
              Nobody has said yet. Pick a person, or Shared.
            </Text>
          ) : null}
        </>
      ) : (
        <Text role="body">{d.owner?.display_name ?? (d.owner_set ? 'Shared' : 'Nobody has said yet')}</Text>
      )}

      {/* The two actions side by side, high enough to reach without scrolling. */}
      {canManage ? (
        <View style={[styles.actions, stack && styles.actionsStacked]}>
          <View style={[styles.action, stack && styles.actionStacked]}>
            <Button
              label={ping.running ? 'Pinging…' : ping.shown ? 'Ping again' : 'Ping test'}
              variant={d.trusted ? 'primary' : 'ghost'}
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
      {canManage && d.trusted ? (
        <Button
          label="Stop trusting this device"
          variant="ghost"
          loading={update.isPending && update.variables?.trusted === false}
          onPress={() => update.mutate({ trusted: false })}
          accessibilityHint="It counts as a new device to review again"
        />
      ) : null}
      {!canManage ? (
        <Text role="bodySmall" color="text2">
          Only an owner or admin can ping, trust or change whose this is.
        </Text>
      ) : null}
      {canManage && stale ? (
        <Text role="bodySmall" color="text2">
          Ping tests run from the agent, which is offline right now.
        </Text>
      ) : null}
      {update.isError ? (
        <Text role="bodySmall" color="red" accessibilityRole="alert">
          {update.error.message}
        </Text>
      ) : null}

      <PingResult d={d} ping={ping} />
      <PingHistory deviceId={d.id} running={ping.running} />

      {canManage || d.risky_ports.length ? (
        <Fold
          title="Open ports"
          value={partial && d.open_risky_ports > 0 ? 'Loading…' : portsValue}
          open={portsOpen}
          onToggle={() => setPortsOpen(!portsOpen)}>
          {partial && d.open_risky_ports > 0 ? (
            <Loader label="Loading open ports" />
          ) : (
            d.risky_ports.map((p) => (
              <View key={p.port} style={styles.port}>
                {/* A web admin page is information, not a warning (server app/ports.py). */}
                <StatusChip tone={p.info ? 'neutral' : 'new'} label={p.info ? `Web admin page · port ${p.port}` : `${p.service} · port ${p.port}`} />
                <Text role="body" color="text2">
                  {portAdvice(p.port, p.service)}
                </Text>
              </View>
            ))
          )}
          {canManage ? (
            <PortCheck
              siteId={siteId}
              deviceId={d.id}
              disabled={!d.ip || stale}
              why={stale ? 'Port checks run from the agent, which is offline right now.' : !d.ip ? 'This device has no known address yet.' : undefined}
            />
          ) : null}
        </Fold>
      ) : null}

      {canManage ? (
        <Fold
          title="Name and type"
          value={`${TYPE_LABEL[d.device_type]} · ${d.custom_name ? 'renamed in KinLAN' : 'the name it reports'}`}
          open={nameOpen}
          onToggle={() => setNameOpen(!nameOpen)}>
          <TextField
            label="Name"
            value={name}
            onChangeText={setName}
            placeholder={d.hostname ?? d.vendor ?? 'Living room TV'}
            autoCapitalize="words"
            returnKeyType="done"
            onSubmitEditing={() => renamed && update.mutate({ custom_name: name.trim() || null })}
            hint="Leave empty to use the name the device reports."
          />
          {renamed ? (
            <Button label="Save name" variant="ghost" loading={update.isPending} onPress={() => update.mutate({ custom_name: name.trim() || null })} />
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
    </>
  );
}

/**
 * A section that rarely needs changing, folded to one row with its current value; opens in place.
 * (Critique, #96: the sheet asked for everything at once.)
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
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityLabel={`${title}: ${value}`}
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [styles.foldHead, pressed && styles.foldPressed]}>
        <View style={styles.foldText}>
          <Text role="silk" color="text2">
            {title}
          </Text>
          <Text role="bodySmall">{value}</Text>
        </View>
        <Icon name="chevronDown" size={18} color={colors.text2} weight={2.25} style={open ? styles.flip : undefined} />
      </Pressable>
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

/** The result card: five reply cells, a plain verdict and the numbers; hidden until there is one. */
function PingResult({ d, ping }: { d: DeviceDetail; ping: ReturnType<typeof usePing> }) {
  const styles = useStyles();
  const { running, status, shown, result, error } = ping;
  if (!running && !shown && status !== 'expired' && status !== 'failed' && !error) return null;
  return (
    <View style={styles.ping}>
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
        <>
          <Text role="title">{verdict(d.display_name, shown)}</Text>
          <Text role="bodySmall" color="text2" tabular>
            {`${shown.received} of ${shown.sent} replies · average ${ms(shown.avg_ms)} · max ${ms(shown.max_ms)} · loss ${Math.round(shown.loss_pct ?? 0)}%`}
            {!result && d.last_ping_test ? ` · ${day(d.last_ping_test.ts)}` : ''}
          </Text>
        </>
      ) : null}
      {error ? (
        <Text role="bodySmall" color="red" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

/** Five reply cells: green for a reply, red for a lost echo, unlit while waiting. */
function Cells({ sent, received, running }: { sent: number; received: number | undefined; running: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.cells} accessible accessibilityLabel={running ? 'Ping running' : received != null ? `${received} of ${sent} replies` : 'No result yet'}>
      {Array.from({ length: sent }, (_, i) => {
        const state = running || received == null ? 'wait' : i < received ? 'ok' : 'lost';
        return <View key={i} style={[styles.cell, state === 'ok' && styles.cellOk, state === 'lost' && styles.cellLost]} />;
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
 * one line each with when, how many replies came back, the average and the loss.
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
    <View style={styles.history}>
      <Text role="silk" color="text2">
        Earlier ping tests
      </Text>
      {earlier.map((t) => (
        <View key={t.id} style={styles.historyRow} accessible accessibilityLabel={`${day(t.ts)}: ${t.received} of ${t.sent} replies, average ${ms(t.avg_ms)}, ${Math.round(t.loss_pct)}% lost`}>
          <Text role="bodySmall" color="text2" tabular>
            {day(t.ts)}
          </Text>
          <Text role="bodySmall" tabular>
            {`${t.received}/${t.sent} · ${ms(t.avg_ms)} · ${Math.round(t.loss_pct)}% lost`}
          </Text>
        </View>
      ))}
      {tests.hasNextPage ? (
        <Button label="Show more" variant="ghost" loading={tests.isFetchingNextPage} onPress={() => void tests.fetchNextPage()} />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  history: { gap: space.s2 },
  historyRow: { flexDirection: 'row', justifyContent: 'space-between', gap: space.s3 },
  center: { minHeight: size.loading, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', gap: space.s2 },
  actionsStacked: { flexDirection: 'column' },
  action: { flex: 1 },
  actionStacked: { flex: 0 },
  ping: { gap: space.s2, backgroundColor: colors.raised, borderRadius: radius.row, padding: space.s4 },
  cells: { flexDirection: 'row', alignItems: 'center', gap: space.s2 },
  cell: { width: 28, height: 28, borderRadius: radius.small, backgroundColor: colors.unlit, borderWidth: 1.5, borderColor: colors.unlitRing },
  cellOk: { backgroundColor: colors.green, borderColor: colors.green },
  cellLost: { backgroundColor: colors.red, borderColor: colors.red },
  port: { gap: space.s2 },
  fold: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  foldHead: { minHeight: touch.min, flexDirection: 'row', alignItems: 'center', gap: space.s3, paddingVertical: space.s2 },
  foldPressed: { opacity: 0.7 },
  foldText: { flex: 1, gap: 2 },
  foldBody: { gap: space.s3, paddingBottom: space.s2 },
  flip: { transform: [{ rotate: '180deg' }] },
}));
