import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import type { Site, SiteStatus } from '@/api/circles';
import { decorative, Sheet, StatusChip, Text, type ChipTone } from '@/components/ui';
import { AccountButton } from '@/features/account/account-sheet';
import { ago } from '@/features/overview/model';
import { colors, radius, size, space, touch, type } from '@/theme';

export const SITE_STATUS: Record<SiteStatus, { tone: ChipTone; label: string }> = {
  online: { tone: 'ok', label: 'Online' },
  degraded: { tone: 'new', label: 'Degraded' },
  unreachable: { tone: 'down', label: 'Unreachable' },
  pending: { tone: 'neutral', label: 'Not paired' },
};

/** A site's state in plain words for list rows: paired or not, and when its agent last reported. */
export function siteStatusLine(site: Site, now: number): string {
  if (site.status === 'pending') return 'Not paired yet';
  return site.last_seen_at ? `Paired · last heard from ${ago(site.last_seen_at, now)}` : 'Paired';
}

/**
 * The tab header. Overview leads with the site name (Title large, so it never competes with the
 * verdict); the other tabs pass `title` and lead with the screen ("Devices", "Alerts"), with the
 * site in the line below (prototype). With two or more sites, the site name opens a switcher.
 */
export function SiteHeader({
  site,
  sites,
  sub,
  onSwitch,
  title,
}: {
  site: Site;
  sites: Site[];
  sub: string;
  onSwitch: (id: string) => void;
  /** The screen's name; when set, the site moves to the subtitle. */
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const openSwitcher = () => {
    setNow(Date.now()); // "last heard from" counts from when the switcher opens
    setOpen(true);
  };
  const many = sites.length > 1;
  const chevron = (size: number, color: string) => (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...decorative}>
      <Path d="M7 10l5 5 5-5z" fill={color} />
    </Svg>
  );
  return (
    <View style={styles.bar}>
      <View style={styles.head}>
        {title ? (
          <>
            <Text role="titleLarge" accessibilityRole="header" numberOfLines={1}>
              {title}
            </Text>
            <Pressable
              disabled={!many}
              onPress={openSwitcher}
              accessibilityRole={many ? 'button' : undefined}
              accessibilityLabel={many ? `${site.name}, ${sub}. Switch site` : `${site.name}, ${sub}`}
              style={({ pressed }) => [styles.subRow, pressed && styles.pressed]}>
              <Text role="bodySmall" color={many ? 'text' : 'text2'} numberOfLines={1} shrink>
                {site.name}
              </Text>
              {many ? chevron(16, colors.text) : null}
              <Text role="bodySmall" color="text2" tabular numberOfLines={1}>
                {` · ${sub}`}
              </Text>
            </Pressable>
          </>
        ) : (
          <>
            <Pressable
              disabled={!many}
              onPress={openSwitcher}
              accessibilityRole={many ? 'button' : 'header'}
              accessibilityLabel={many ? `${site.name}. Switch site` : site.name}
              style={({ pressed }) => [styles.name, pressed && styles.pressed]}>
              <Text role="titleLarge" numberOfLines={1} shrink>
                {site.name}
              </Text>
              {many ? chevron(20, colors.text) : null}
            </Pressable>
            <Text role="bodySmall" color="text2" tabular>
              {sub}
            </Text>
          </>
        )}
        <Sheet open={open} onClose={() => setOpen(false)} title="Switch site">
          <View style={styles.list}>
            {sites.map((s) => {
              const st = SITE_STATUS[s.status];
              const current = s.id === site.id;
              return (
                <Pressable
                  key={s.id}
                  onPress={() => {
                    setOpen(false);
                    onSwitch(s.id);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: current }}
                  accessibilityLabel={`${s.name}, ${st.label}`}
                  style={({ pressed }) => [styles.row, current && styles.current, pressed && styles.pressed]}>
                  <View style={styles.rowText}>
                    <Text role="title">{s.name}</Text>
                    <Text role="bodySmall" color="text2">
                      {current ? `Showing now · ${siteStatusLine(s, now)}` : siteStatusLine(s, now)}
                    </Text>
                  </View>
                  <StatusChip tone={st.tone} label={st.label} />
                </Pressable>
              );
            })}
          </View>
        </Sheet>
      </View>
      <AccountButton />
    </View>
  );
}

/**
 * The header while the Circle and its sites load: the same rows and heights as the Overview
 * header (name, subtitle line, avatar), so nothing below moves when the real one arrives.
 */
export function SiteHeaderSkeleton() {
  return (
    <View style={styles.bar} accessible={false}>
      <View style={styles.head}>
        <View style={styles.name}>
          <View style={styles.skelName} />
        </View>
        <View style={styles.skelLine}>
          <View style={styles.skelSub} />
        </View>
      </View>
      <AccountButton />
    </View>
  );
}

const styles = StyleSheet.create({
  skelName: { width: 140, height: type.titleLarge.fontSize, borderRadius: radius.small, backgroundColor: colors.card },
  skelLine: { height: type.bodySmall.lineHeight, justifyContent: 'center' },
  skelSub: { width: 180, height: type.bodySmall.fontSize, borderRadius: radius.small, backgroundColor: colors.card },
  bar: { flexDirection: 'row', alignItems: 'flex-start', gap: space.s3 },
  head: { flex: 1, gap: 2 },
  // maxWidth: sized to the name, but never past the avatar, so a long name ends in an ellipsis.
  name: { flexDirection: 'row', alignItems: 'center', gap: space.s1, alignSelf: 'flex-start', maxWidth: '100%', minHeight: touch.min, borderRadius: radius.pill },
  subRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', maxWidth: '100%', minHeight: 24, flexShrink: 1 },
  pressed: { opacity: 0.7 },
  list: { gap: space.item },
  row: {
    minHeight: size.row,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s3,
    backgroundColor: colors.raised,
    borderRadius: radius.row,
    paddingHorizontal: space.s4,
    paddingVertical: space.s3,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  current: { borderColor: colors.yellow },
  rowText: { flex: 1, gap: 2 },
});
