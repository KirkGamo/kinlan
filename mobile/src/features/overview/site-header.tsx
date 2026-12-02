import { useState } from 'react';
import { Pressable, View } from 'react-native';

import type { Site, SiteStatus } from '@/api/circles';
import { Icon, Sheet, StatusChip, Text, type ChipTone } from '@/components/ui';
import { AccountButton } from '@/features/account/account-sheet';
import { ago } from '@/features/overview/model';
import { radius, space, touch, type, makeStyles, useTheme } from '@/theme';

import { Checkmark, GroupItem, InsetGroup } from './inset-group';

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
 * The tab header (DESIGN.md "The tab shell"). Overview's large title is the site name; the other
 * tabs pass `title` and lead with the screen ("Devices", "Alerts"), with the site in the line
 * below. With two or more sites, the site name opens the switcher: a short sheet listing the
 * sites, a checkmark on the one showing (an iOS menu as a sheet). Your avatar sits on the right.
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
  const styles = useStyles();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const openSwitcher = () => {
    setNow(Date.now()); // "last heard from" counts from when the switcher opens
    setOpen(true);
  };
  const many = sites.length > 1;
  return (
    <View style={styles.bar}>
      <View style={styles.head}>
        {title ? (
          <>
            <Text role="largeTitle" accessibilityRole="header" numberOfLines={1}>
              {title}
            </Text>
            <Pressable
              disabled={!many}
              onPress={openSwitcher}
              accessibilityRole={many ? 'button' : undefined}
              accessibilityLabel={many ? `${site.name}, ${sub}. Switch site` : `${site.name}, ${sub}`}
              hitSlop={many ? { top: 12, bottom: 12 } : undefined}
              style={({ pressed }) => [styles.subRow, pressed && styles.pressed]}>
              <Text role="subheadline" color={many ? 'text' : 'text2'} numberOfLines={1} shrink>
                {site.name}
              </Text>
              {many ? <Icon name="chevronDown" size={14} color={colors.accentInk} weight={2.4} /> : null}
              <Text role="subheadline" color="text2" tabular numberOfLines={1} shrink>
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
              <Text role="largeTitle" numberOfLines={1} shrink>
                {site.name}
              </Text>
              {many ? (
                <View style={styles.switchGlyph}>
                  <Icon name="chevronDown" size={20} color={colors.accentInk} weight={2.4} />
                </View>
              ) : null}
            </Pressable>
            <Text role="subheadline" color="text2" tabular>
              {sub}
            </Text>
          </>
        )}
        <Sheet open={open} onClose={() => setOpen(false)} title="Switch site">
          <InsetGroup onSheet>
            {sites.map((s) => {
              const st = SITE_STATUS[s.status];
              const current = s.id === site.id;
              return (
                <GroupItem
                  key={s.id}
                  title={s.name}
                  subtitle={current ? `Showing now · ${siteStatusLine(s, now)}` : siteStatusLine(s, now)}
                  end={
                    <>
                      <StatusChip tone={st.tone} label={st.label} />
                      <Checkmark on={current} />
                    </>
                  }
                  chevron={false}
                  onPress={() => {
                    setOpen(false);
                    onSwitch(s.id);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: current }}
                  accessibilityLabel={`${s.name}, ${st.label}`}
                />
              );
            })}
          </InsetGroup>
        </Sheet>
      </View>
      <View style={styles.avatar}>
        <AccountButton />
      </View>
    </View>
  );
}

/**
 * The header while the Circle and its sites load: the same rows and heights as the Overview
 * header (name, subtitle line, avatar), so nothing below moves when the real one arrives.
 */
export function SiteHeaderSkeleton() {
  const styles = useStyles();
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
      <View style={styles.avatar}>
        <AccountButton />
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  skelName: { width: 160, height: type.largeTitle.fontSize, borderRadius: radius.small, backgroundColor: colors.fill },
  skelLine: { height: type.subheadline.lineHeight, justifyContent: 'center' },
  skelSub: { width: 200, height: type.subheadline.fontSize - 2, borderRadius: radius.small, backgroundColor: colors.tertiaryFill },
  bar: { flexDirection: 'row', alignItems: 'flex-start', gap: space.s3 },
  head: { flex: 1, gap: 2 },
  // maxWidth: sized to the name, but never past the avatar, so a long name ends in an ellipsis.
  name: { flexDirection: 'row', alignItems: 'center', gap: space.s1, alignSelf: 'flex-start', maxWidth: '100%', minHeight: touch.min },
  switchGlyph: { width: 28, height: 28, borderRadius: radius.pill, backgroundColor: colors.tertiaryFill, alignItems: 'center', justifyContent: 'center', marginLeft: space.s1 },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', maxWidth: '100%', minHeight: 24, flexShrink: 1 },
  // The avatar lines up with the large title's middle.
  avatar: { minHeight: touch.min, justifyContent: 'center' },
  pressed: { opacity: 0.6 },
}));
