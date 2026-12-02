import { router } from 'expo-router';

import { useCheckup } from '@/api/checkup';
import { Row } from '@/components/ui';
import { InsetGroup } from '@/features/overview/inset-group';

import { topAttention } from './model';
import { itemTitle, STATUS_CHIP } from './steps';

/**
 * Overview's way into the Security Checkup: "Security Checkup · 5 of 9 done" and the first item
 * that needs attention. The tab bar stays at four tabs.
 */
export function CheckupCard({ siteId }: { siteId: string }) {
  const checkup = useCheckup(siteId, 60_000);
  const data = checkup.data;
  const top = data ? topAttention(data.items) : undefined;
  // The first open item names what to do next, with its status in words (never colour alone).
  const subtitle = data
    ? top
      ? `${STATUS_CHIP[top.status].label}: ${itemTitle(top)}`
      : 'Everything on the list is done.'
    : checkup.isError
      ? 'Couldn’t load it. Open it to try again.'
      : 'Loading…';
  const value = data ? `${data.done} of ${data.total} done` : undefined;
  return (
    <InsetGroup header="Security">
      <Row
        title="Security Checkup"
        subtitle={subtitle}
        icon="shield"
        value={value}
        onPress={() => router.push({ pathname: '/checkup', params: { site: siteId } })}
        accessibilityLabel={`Security Checkup${value ? `, ${value}` : ''}. ${subtitle}`}
        accessibilityHint="Opens the checklist of fixes for this network"
      />
    </InsetGroup>
  );
}
