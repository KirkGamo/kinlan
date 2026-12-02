import type { ReactNode } from 'react';
import { Switch, View } from 'react-native';

import { useUpdateAlertSettings, type AlertSettings } from '@/api/settings';
import { InfoButton, SegmentedControl, Text } from '@/components/ui';
import { haptics } from '@/haptics';
import { makeStyles, space, touch, useTheme } from '@/theme';

import { InsetGroup, ListRow, Separator } from './inset-list';

/** A switch in KinLAN's colours: the yellow track (selection), black thumb on it. */
export function KinSwitch({
  value,
  onValueChange,
  disabled,
  accessibilityLabel,
}: {
  value: boolean;
  onValueChange: (on: boolean) => void;
  disabled?: boolean;
  accessibilityLabel: string;
}) {
  const { colors } = useTheme();
  return (
    <Switch
      value={value}
      disabled={disabled}
      onValueChange={onValueChange}
      trackColor={{ false: colors.fill, true: colors.yellow }}
      thumbColor={value ? colors.onYellow : colors.thumb}
      // react-native-web reads its own props for the thumb; without them it paints a default teal.
      {...({ activeThumbColor: colors.onYellow, activeTrackColor: colors.yellow } as object)}
      accessibilityLabel={accessibilityLabel}
    />
  );
}

/** Thresholds offered; a value set elsewhere that isn't one of them is shown as its own segment. */
function withCurrent(options: { key: string; label: string }[], current: number, label: (v: number) => string) {
  const key = String(Math.round(current));
  if (options.some((o) => o.key === key)) return options;
  return [...options, { key, label: label(Math.round(current)) }].sort((a, b) => Number(a.key) - Number(b.key));
}

const LATENCY = [100, 150, 250, 500].map((v) => ({ key: String(v), label: `${v} ms` }));
const LOSS = [2, 5, 10].map((v) => ({ key: String(v), label: `${v}%` }));
const OFFLINE = [120, 300, 600].map((v) => ({ key: String(v), label: `${v / 60} min` }));

/**
 * The alert thresholds for one site. Owners and admins change them with segmented controls;
 * viewers see each one as a value.
 */
export function Thresholds({ siteId, siteName, value, manage }: { siteId: string; siteName: string; value: AlertSettings; manage: boolean }) {
  const update = useUpdateAlertSettings(siteId);
  const rows = [
    {
      key: 'latency',
      title: 'Slow internet',
      hint: 'Average over 5 minutes',
      full: 'Alert when internet replies average more than this for 5 minutes.',
      label: 'Slow internet threshold',
      options: withCurrent(LATENCY, value.latency_ms, (v) => `${v} ms`),
      current: String(Math.round(value.latency_ms)),
      shown: `${Math.round(value.latency_ms)} ms`,
      set: (k: string) => update.mutate({ latency_ms: Number(k) }),
    },
    {
      key: 'loss',
      title: 'Lost data',
      hint: 'Share of pings with no reply',
      full: 'Alert when more than this share of pings gets no reply.',
      label: 'Lost data threshold',
      options: withCurrent(LOSS, value.loss_pct, (v) => `${v}%`),
      current: String(Math.round(value.loss_pct)),
      shown: `${value.loss_pct}%`,
      set: (k: string) => update.mutate({ loss_pct: Number(k) }),
    },
    {
      key: 'offline',
      title: 'Unreachable after',
      hint: 'Agent silent this long',
      full: 'How long the agent can be silent before the site counts as down.',
      label: 'Unreachable after',
      options: withCurrent(OFFLINE, value.offline_seconds, (v) => `${Math.round(v / 60)} min`),
      current: String(Math.round(value.offline_seconds)),
      shown: `${Math.round(value.offline_seconds / 60)} min`,
      set: (k: string) => update.mutate({ offline_seconds: Number(k) }),
    },
  ];
  return (
    <>
      <InsetGroup
        header={`Alerts for ${siteName}`}
        info={
          <InfoButton
            topic="alert settings"
            title="Alert settings"
            icon="bell"
            sentence={manage ? 'These settings apply to everyone in the Circle.' : 'Owners and admins change these for everyone in the Circle.'}
            bullets={[...rows.map((r) => `${r.title}: ${r.full}`), `New devices: ${NEW_DEVICE_FULL}`]}
          />
        }
        footer={manage ? 'Applies to everyone in the Circle.' : 'Owners and admins change these.'}>
        {rows.map((r) =>
          manage ? (
            <ThresholdRow key={r.key} title={r.title} hint={r.hint}>
              <SegmentedControl label={r.label} options={r.options} value={r.current} onChange={(k) => (update.isPending ? undefined : r.set(k))} />
            </ThresholdRow>
          ) : (
            <ListRow key={r.key} title={r.title} subtitle={r.hint} value={r.shown} />
          ),
        )}
        <ListRow
          title="New devices"
          subtitle="Joins after the first scan"
          end={
            <KinSwitch
              value={value.notify_new_device}
              disabled={!manage || update.isPending}
              onValueChange={(on) => {
                haptics.toggle(on);
                update.mutate({ notify_new_device: on });
              }}
              accessibilityLabel="Alert about new devices"
            />
          }
        />
      </InsetGroup>
      {update.isError ? (
        <Text role="footnote" color="red" accessibilityRole="alert">
          {update.error.message}
        </Text>
      ) : null}
    </>
  );
}

const NEW_DEVICE_FULL = 'Alert when a device joins that wasn’t there at the first scan.';

function ThresholdRow({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.threshold}>
      <Text role="body">{title}</Text>
      <Text role="footnote" color="text2" numberOfLines={1}>
        {hint}
      </Text>
      <View style={styles.control}>{children}</View>
      <Separator inset={space.s4} />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  threshold: { minHeight: touch.min, paddingHorizontal: space.s4, paddingVertical: space.s3, gap: 2 },
  control: { paddingTop: space.s2 },
}));
