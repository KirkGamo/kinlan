import { useOpenAlertCount } from '@/api/alerts';
import { TabsShell } from '@/components/ui';

/**
 * Web build: the same tab shell as Android (JS tabs with KinLAN's bar), so the browser review
 * matches the phone. The bar's material is a real backdrop-filter blur here.
 */
export default function WebTabsLayout() {
  const open = useOpenAlertCount();
  return <TabsShell badges={{ alerts: open }} />;
}
