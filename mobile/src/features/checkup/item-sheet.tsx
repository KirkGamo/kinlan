import { useTick, type CheckupItem } from '@/api/checkup';
import { Button, Sheet, StatusChip, Text } from '@/components/ui';
import { haptics } from '@/haptics';
import { useNow } from '@/hooks/use-now';

import { MakerTipCard, Note, SheetHeader, Steps } from './guide';
import { itemMeta, shortDate } from './model';
import { GUIDES, isStandingKey, itemTitle, makerTip, STATUS_CHIP } from './steps';

/**
 * One Checkup item (plan 2026-12-01, 4.3): what it means in one plain sentence, how it stands now,
 * the numbered steps, and a tip for the router's maker when it's one we know. Manual items have
 * "Mark as done" / "Not done yet" (owners and admins); a risky-service item opens the device.
 */
export function CheckupItemSheet({
  item,
  siteId,
  routerVendor,
  canManage,
  onClose,
  onOpenDevice,
  onReviewDevices,
}: {
  item: CheckupItem | null;
  siteId: string;
  routerVendor: string | null | undefined;
  canManage: boolean;
  onClose: () => void;
  onOpenDevice: (deviceId: string) => void;
  onReviewDevices: () => void;
}) {
  const now = useNow(30_000);
  const tick = useTick(siteId);
  const chip = item ? STATUS_CHIP[item.status] : null;
  const guide = item && isStandingKey(item.key) ? GUIDES[item.key] : null;
  const tip = item && isStandingKey(item.key) ? makerTip(routerVendor, item.key) : null;
  const manual = item?.group === 'manual';

  return (
    <Sheet
      open={item != null}
      onClose={onClose}
      detents={['medium', 'large']}
      title={item ? itemTitle(item) : 'Checkup'}
      icon="shield"
      meta={
        item && chip ? (
          <>
            <StatusChip tone={chip.tone} label={chip.label} />
            <Text role="footnote" color="text2" tabular>
              {itemMeta(item, now)}
            </Text>
          </>
        ) : null
      }>
      {item && guide ? (
        <>
          <Text role="body">{guide.what}</Text>
          {/* How it stands now, from the server (e.g. "2 devices have a risky service open"). */}
          {item.status !== 'done' || !manual ? (
            <Text role="callout" color="text2">
              {item.summary}
            </Text>
          ) : null}

          {manual && canManage ? (
            item.status === 'done' ? (
              <Button
                label="Not done yet"
                variant="tinted"
                loading={tick.isPending}
                onPress={() => tick.mutate({ item: item.key, done: false })}
                accessibilityHint="Moves it back to Needs attention"
              />
            ) : (
              <Button
                label="Mark as done"
                loading={tick.isPending}
                onPress={() => tick.mutate({ item: item.key, done: true }, { onSuccess: haptics.confirm, onError: haptics.reject })}
                accessibilityHint="Records that you changed this on the router. It doesn’t change the health grade."
              />
            )
          ) : null}
          {item.key === 'firmware' && item.due_at && item.status === 'done' ? (
            <Note>{`Check again by ${shortDate(item.due_at, now)}: KinLAN asks every 90 days.`}</Note>
          ) : null}
          {item.key === 'ports' && item.device_id ? (
            <Button label="Open the device" variant="tinted" onPress={() => onOpenDevice(item.device_id as string)} />
          ) : null}
          {item.key === 'devices_reviewed' && item.status === 'attention' ? (
            <Button label="Review in Devices" variant="tinted" onPress={onReviewDevices} />
          ) : null}
          {tick.isError ? <Note color="red">{tick.error.message}</Note> : null}

          <SheetHeader title="How to fix it" />
          <Steps steps={guide.steps} />
          {tip ? <MakerTipCard tip={tip} /> : null}
          {!canManage ? <Note>Only an owner or admin can change these.</Note> : null}
        </>
      ) : null}
    </Sheet>
  );
}
