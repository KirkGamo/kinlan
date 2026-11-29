import { useOpenAlertCount } from '@/api/alerts';
import { TabsShell } from '@/components/ui';

/**
 * The four tabs on Android: KinLAN's translucent tab bar (DESIGN.md "Tab bar"), the same as on
 * the web. The red badge on Alerts counts open alerts.
 */
export default function TabsLayout() {
  const open = useOpenAlertCount();
  return <TabsShell badges={{ alerts: open }} />;
}
