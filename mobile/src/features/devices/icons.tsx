import type { DeviceType } from '@/api/overview';
import { Icon, type IconName } from '@/components/ui';
import { useTheme } from '@/theme';

/** The glyph from the app's icon set for each device type, plus the internet. */
export const DEVICE_ICONS: Record<DeviceType | 'internet', IconName> = {
  router: 'router',
  computer: 'desktop',
  laptop: 'laptop',
  phone: 'phone',
  tv: 'tv',
  printer: 'printer',
  unknown: 'question',
  internet: 'globe',
};

export const TYPE_LABEL: Record<DeviceType, string> = {
  router: 'Router',
  computer: 'Computer',
  laptop: 'Laptop',
  phone: 'Phone',
  tv: 'TV',
  printer: 'Printer',
  unknown: 'Other',
};

export function DeviceIcon({ type, size = 22, color }: { type: DeviceType | 'internet'; size?: number; color?: string }) {
  const { colors } = useTheme();
  return <Icon name={DEVICE_ICONS[type]} size={size} color={color ?? colors.text} />;
}
