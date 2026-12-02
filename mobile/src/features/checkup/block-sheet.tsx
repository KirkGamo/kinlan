import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { useBlockDevice, useCheckup } from '@/api/checkup';
import { useDevice } from '@/api/devices';
import type { BlockState } from '@/api/overview';
import { Button, Icon, Loader, Sheet, StatusChip, Text, type ChipTone } from '@/components/ui';
import { DEVICE_ICONS } from '@/features/devices/icons';
import { isPrivateAddress } from '@/features/devices/model';
import { haptics } from '@/haptics';
import { makeStyles, radius, size, space, touch, useTheme } from '@/theme';

import { MakerTipCard, Note, SheetHeader, Steps } from './guide';
import { BLOCK_GUIDE, BLOCK_PRIVATE_NOTE, makerTip } from './steps';

/** The block state as a chip (colour, glyph and word). KinLAN only confirms; the router blocks. */
export function blockChip(state: BlockState): { tone: ChipTone; label: string } | null {
  if (state === 'blocking') return { tone: 'new', label: 'Blocking…' };
  if (state === 'confirmed') return { tone: 'ok', label: 'Blocked, confirmed' };
  if (state === 'seen_again') return { tone: 'down', label: 'Still on the network' };
  return null;
}

/**
 * The guided block (plan 2026-12-01, 4.3): steps for the router's block list, the device's
 * hardware address ready to copy, a tip for the router's maker, then "I've blocked it". The scans
 * then confirm the device is gone. KinLAN never blocks anything itself, and never says it does.
 */
export function BlockSheet({
  deviceId,
  siteId,
  canManage,
  onClose,
  onOpenDevice,
}: {
  deviceId: string | null;
  siteId: string;
  canManage: boolean;
  onClose: () => void;
  /** From the Checkup: open the device's own sheet (to say whose it is or trust it). */
  onOpenDevice?: (deviceId: string) => void;
}) {
  const styles = useStyles();
  const device = useDevice(deviceId, siteId);
  const d = device.data;
  const chip = d ? blockChip(d.block_state) : null;
  return (
    <Sheet
      open={deviceId != null}
      onClose={onClose}
      detents={['medium', 'large']}
      title={d ? (d.trusted && d.block_state === 'none' ? d.display_name : `Block ${d.display_name}`) : 'Block this device'}
      icon={d ? DEVICE_ICONS[d.device_type] : undefined}
      meta={
        d && (chip || d.reported_by_name) ? (
          <>
            {chip ? <StatusChip tone={chip.tone} label={chip.label} /> : null}
            {d.reported_by_name ? (
              <Text role="footnote" color="text2">
                {`Reported by ${d.reported_by_name}`}
              </Text>
            ) : null}
          </>
        ) : null
      }>
      {deviceId != null && device.isPending ? (
        <View style={styles.center}>
          <Loader label="Loading the device" />
        </View>
      ) : device.isError && !d ? (
        <>
          <Note color="red">{device.error.message}</Note>
          <Button label="Try again" variant="tinted" onPress={() => void device.refetch()} />
        </>
      ) : d ? (
        <Body
          key={d.id}
          deviceId={d.id}
          siteId={siteId}
          mac={d.mac}
          state={d.block_state}
          trusted={d.trusted}
          canManage={canManage}
          onOpenDevice={onOpenDevice ? () => onOpenDevice(d.id) : undefined}
        />
      ) : null}
    </Sheet>
  );
}

function Body({
  deviceId,
  siteId,
  mac,
  state,
  trusted,
  canManage,
  onOpenDevice,
}: {
  deviceId: string;
  siteId: string;
  mac: string;
  state: BlockState;
  trusted: boolean;
  canManage: boolean;
  onOpenDevice?: () => void;
}) {
  const block = useBlockDevice(deviceId, siteId);
  const vendor = useCheckup(siteId, 60_000).data?.router_vendor;
  const tip = makerTip(vendor, 'block');
  // A trusted device with no block recorded needs nothing here: no steps, no block actions.
  const settled = trusted && state === 'none';
  const showSteps = !settled && (state === 'none' || state === 'seen_again');

  return (
    <>
      {settled ? (
        <Text role="body">Marked as trusted: someone in this Circle knows whose it is, so there’s nothing to block.</Text>
      ) : state === 'blocking' ? (
        <Text role="body">
          You said you blocked it on the router. KinLAN is waiting for two scans without it (about 10 minutes) to confirm it’s gone.
        </Text>
      ) : state === 'confirmed' ? (
        <Text role="body">Blocked, confirmed: the scans haven’t seen it since you blocked it on the router.</Text>
      ) : state === 'seen_again' ? (
        <Text role="body">It was seen on the network after you blocked it. Try the steps again, and check the router saved the change.</Text>
      ) : (
        <Text role="body">{BLOCK_GUIDE.what}</Text>
      )}

      {showSteps ? (
        <>
          <SheetHeader title="On your router" />
          <Steps steps={BLOCK_GUIDE.steps} />
        </>
      ) : null}

      {settled ? null : (
        <>
          <SheetHeader title="Hardware address (MAC)" />
          <MacRow mac={mac} />
        </>
      )}
      {showSteps && tip ? <MakerTipCard tip={tip} /> : null}
      {showSteps && (isPrivateAddress(mac) || state === 'seen_again') ? <Note>{BLOCK_PRIVATE_NOTE}</Note> : null}

      {settled ? null : canManage ? (
        <>
          {showSteps ? (
            <Button
              label="I’ve blocked it"
              loading={block.isPending && block.variables === true}
              onPress={() => block.mutate(true, { onSuccess: haptics.confirm, onError: haptics.reject })}
              accessibilityHint="Tell KinLAN you added it to the router’s block list. The next scans confirm it’s gone."
            />
          ) : null}
          {state !== 'none' ? (
            <Button
              label="Undo"
              variant="plain"
              loading={block.isPending && block.variables === false}
              onPress={() => block.mutate(false)}
              accessibilityHint="Clears “I’ve blocked it”. To let the device back on, remove it from the router’s block list too."
            />
          ) : null}
        </>
      ) : (
        <Note>Only an owner or admin can block a device on the router.</Note>
      )}
      {block.isError ? <Note color="red">{block.error.message}</Note> : null}
      {onOpenDevice ? <Button label="Open the device" variant="tinted" onPress={onOpenDevice} accessibilityHint="Say whose it is, or mark it as trusted" /> : null}
    </>
  );
}

/** The hardware address, selectable, with a Copy button that says when it's copied. */
function MacRow({ mac }: { mac: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2_000);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = async () => {
    try {
      await Clipboard.setStringAsync(mac);
      haptics.confirm();
      setCopied(true);
    } catch {
      haptics.reject();
    }
  };
  return (
    <View style={styles.group}>
      <View style={styles.mac}>
        <View style={styles.macText}>
          <Text role="body" tabular selectable>
            {mac}
          </Text>
        </View>
        <Pressable
          onPress={() => void copy()}
          accessibilityRole="button"
          accessibilityLabel={copied ? 'Copied' : 'Copy the hardware address'}
          hitSlop={8}
          style={({ pressed }) => [styles.copy, pressed && styles.pressed]}>
          <Icon name={copied ? 'checkmark' : 'copy'} size={17} color={colors.tint} weight={2} />
          <Text role="subheadline" color="tint" strong accessibilityLiveRegion="polite">
            {copied ? 'Copied' : 'Copy'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  center: { minHeight: size.loading, alignItems: 'center', justifyContent: 'center' },
  group: {
    backgroundColor: colors.tertiaryGroupedBackground,
    borderRadius: radius.group,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  mac: { minHeight: touch.min, flexDirection: 'row', alignItems: 'center', gap: space.s3, paddingLeft: space.s4, paddingRight: space.s2 },
  macText: { flex: 1 },
  copy: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s1,
    paddingHorizontal: space.s2,
    borderRadius: radius.inner,
  },
  pressed: { opacity: 0.7 },
}));
