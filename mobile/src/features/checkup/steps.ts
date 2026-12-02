/**
 * What each Checkup item means and how to fix it, in plain words (plan 2026-12-01, 4.3). A term
 * that isn't everyday gets a gloss in brackets. Router menus differ by model and by internet
 * provider, so the maker tips say where to look on many of them, never that it's exactly there.
 *
 * KinLAN never changes the router and never blocks a device itself: these steps are for the person
 * to follow on their router's own settings page.
 */
import type { CheckupItem, CheckupKey, CheckupStatus } from '@/api/checkup';
import type { ChipTone } from '@/components/ui';

export type Guide = {
  /** One plain sentence: what it is and why it matters. */
  what: string;
  /** Numbered steps. */
  steps: string[];
};

const OPEN_ROUTER =
  'On a phone or PC on this network, open a browser and go to the router’s address (printed on its label, often 192.168.1.1 or 192.168.0.1). Sign in with its admin password.';

export const GUIDES: Record<CheckupKey, Guide> = {
  ports: {
    what: 'Some services let other computers on the network sign in to a device or read its files. Left on by accident, they’re an easy way in.',
    steps: [
      'Open the device below to see which service is open.',
      'On that device, turn the service off: Remote Desktop and file sharing are in Windows Settings; Telnet and FTP are in the device’s own settings page.',
      'Tap Check again here to confirm it’s closed.',
    ],
  },
  devices_reviewed: {
    what: 'A device nobody has recognised could be a neighbour or a stranger using your Wi-Fi.',
    steps: [
      'Open Devices and pick Needs review.',
      'For each one, say whose it is, or mark it as trusted.',
      'If nobody recognises one, tap “I don’t recognise this” on it. An owner or admin can then block it on the router.',
    ],
  },
  upnp: {
    what: 'UPnP (lets apps and games open ports on your router without asking) also lets harmful software open a way in from the internet.',
    steps: [
      OPEN_ROUTER,
      'Find UPnP: often under Advanced, NAT Forwarding, Application or Network.',
      'Turn it off and save. If a game console or a video call stops working, you can turn it back on.',
      'Tap Check again to confirm.',
    ],
  },
  admin_http: {
    what: 'The router’s settings page uses plain HTTP (not encrypted), so anyone on the network could read its password as you sign in.',
    steps: [
      OPEN_ROUTER,
      'If it offers HTTPS for its settings page (often under System or Administration), turn it on.',
      'Either way, give the settings page a strong admin password of its own.',
      'Turn off remote management (changing the router’s settings from the internet) if it’s on.',
      'Tap Check again to confirm.',
    ],
  },
  dns: {
    what: 'DNS (turns names like google.com into addresses) answered with the wrong addresses, so someone could send you to fake websites. A VPN or a filtered school or office network can also cause this.',
    steps: [
      OPEN_ROUTER,
      'Find the DNS settings: often under Internet, WAN, LAN or DHCP.',
      'Set it to get DNS automatically from your internet provider, or to a trusted resolver such as 1.1.1.1 or 8.8.8.8.',
      'Change the router’s admin password too, in case someone changed the DNS on purpose.',
      'Tap Check again to confirm.',
    ],
  },
  admin_password: {
    what: 'Anyone who knows the router’s admin password can change any setting, including the Wi-Fi password and DNS.',
    steps: [
      OPEN_ROUTER,
      'Find the admin or login password: often under System, Administration or Management.',
      'Choose a long password that isn’t the Wi-Fi password or the one printed on the router, and keep it somewhere safe.',
      'Save, then come back and tap Mark as done.',
    ],
  },
  wifi_encryption: {
    what: 'Wi-Fi security scrambles what travels over the air. The old kinds (WEP, WPA and TKIP) can be broken in minutes.',
    steps: [
      OPEN_ROUTER,
      'Open the Wi-Fi security settings: often called Wireless or WLAN.',
      'Choose WPA2-PSK with AES, or WPA3. Pick WPA2/WPA3 mixed if older devices need it.',
      'Use a Wi-Fi password of at least 12 characters that isn’t a name or a date.',
      'Save. Every device will need the new password to join again. Then tap Mark as done.',
    ],
  },
  wps: {
    what: 'WPS (joining Wi-Fi by pressing a button or typing an 8-digit PIN) can be guessed, which gives away the Wi-Fi password.',
    steps: [OPEN_ROUTER, 'Find WPS: often in the Wi-Fi, Wireless or WLAN settings.', 'Turn it off and save, then tap Mark as done.'],
  },
  firmware: {
    what: 'Firmware is the router’s own software. Updates fix security holes that attackers already know about.',
    steps: [
      OPEN_ROUTER,
      'Find the firmware or system update page: often under System, Management or Maintenance.',
      'Check for an update and install it. Don’t turn the router off while it updates.',
      'While you’re there, turn on a guest network for visitors, so they stay off your own devices.',
      'Come back and tap Mark as done. KinLAN asks again in 90 days.',
    ],
  },
};

/** Blocking a device on the router: the person does it; the scans confirm it. */
export const BLOCK_GUIDE: Guide = {
  what: 'KinLAN can’t block a device itself. Your router can: add the device to its block list, then KinLAN watches the next scans to confirm it’s gone.',
  steps: [
    OPEN_ROUTER,
    'Find the block list: often called MAC filter, Access control, Parental controls or Device management.',
    'Add this device’s hardware address (below) to the list, then save.',
    'Come back and tap “I’ve blocked it”.',
  ],
};

/** Phones that hide their real address can come back with a new one. */
export const BLOCK_PRIVATE_NOTE =
  'If it comes back, it may have joined with a new private address: change the Wi-Fi password too, and give it only to the people you trust.';

// ---------------------------------------------------------------- maker tips

type TipKey = CheckupKey | 'block';
type Maker = { name: string; address: string; where: Partial<Record<TipKey, string>> };

/** Where things usually are on the routers most common on the networks KinLAN watches. */
const MAKERS: Record<'tplink' | 'huawei' | 'zte' | 'fiberhome', Maker> = {
  tplink: {
    name: 'TP-Link',
    address: 'tplinkwifi.net or 192.168.0.1',
    where: {
      upnp: 'Advanced → NAT Forwarding → UPnP',
      admin_http: 'Advanced → System → Administration',
      dns: 'Advanced → Network → Internet, or DHCP Server',
      admin_password: 'Advanced → System → Administration',
      wifi_encryption: 'Advanced → Wireless → Wireless Settings',
      wps: 'Advanced → Wireless → WPS',
      firmware: 'Advanced → System → Firmware Update',
      block: 'Advanced → Security → Access Control',
    },
  },
  huawei: {
    name: 'Huawei',
    address: '192.168.100.1 or 192.168.3.1',
    where: {
      upnp: 'Forward Rules, or More Functions → UPnP',
      dns: 'LAN → DHCP Server Configuration',
      admin_password: 'System Tools → Modify Login Password',
      wifi_encryption: 'WLAN → WLAN Basic Configuration',
      wps: 'WLAN → WLAN Basic Configuration → WPS',
      firmware: 'System Tools → Firmware Upgrade',
      block: 'Security → WLAN MAC Filter',
    },
  },
  zte: {
    name: 'ZTE',
    address: '192.168.1.1',
    where: {
      upnp: 'Application → UPnP',
      dns: 'Local Network → LAN → DHCP Server',
      admin_password: 'Management & Diagnosis → Account Management',
      wifi_encryption: 'Local Network → WLAN → WLAN Basic → Security',
      wps: 'Local Network → WLAN → WPS',
      firmware: 'Management & Diagnosis → System Management → Firmware Upgrade',
      block: 'Internet → Security → MAC Filter',
    },
  },
  fiberhome: {
    name: 'FiberHome',
    address: '192.168.1.1',
    where: {
      upnp: 'Application → UPnP',
      dns: 'Network → LAN Settings → DHCP',
      admin_password: 'Management → User Management',
      wifi_encryption: 'Network → WLAN Settings → Advanced',
      wps: 'Network → WLAN Settings → WPS',
      firmware: 'Management → Device Management → Upgrade',
      block: 'Security → MAC Filter',
    },
  },
};

/** The maker named in the router's vendor string (from its MAC address), if it's one we know. */
function makerOf(vendor: string | null | undefined): Maker | null {
  const v = (vendor ?? '').toLowerCase().replace(/[^a-z]/g, '');
  if (v.includes('tplink')) return MAKERS.tplink;
  if (v.includes('huawei')) return MAKERS.huawei;
  if (v.includes('zte')) return MAKERS.zte;
  if (v.includes('fiberhome')) return MAKERS.fiberhome;
  return null;
}

export type MakerTip = { maker: string; text: string };

/** "On many TP-Link routers: …" for this item, when the router's maker is one we know. */
export function makerTip(vendor: string | null | undefined, key: TipKey): MakerTip | null {
  const maker = makerOf(vendor);
  if (!maker) return null;
  const where = maker.where[key];
  const address = `The settings page is usually at ${maker.address}.`;
  return {
    maker: maker.name,
    text: where ? `${address} Then look under ${where}.` : address,
  };
}

/** Menu names change with the model and with the internet provider's own firmware. */
export const TIP_CAVEAT = 'Menu names vary by model and internet provider.';

// ---------------------------------------------------------------- status

/** Each status as a chip: colour, glyph and word (never colour alone). */
export const STATUS_CHIP: Record<CheckupStatus, { tone: ChipTone; label: string }> = {
  done: { tone: 'ok', label: 'Done' },
  attention: { tone: 'new', label: 'To do' },
  unknown: { tone: 'neutral', label: 'Not checked' },
  stale: { tone: 'neutral', label: 'Agent offline' }, // the app's stale wording (Overview's verdict)
};

export const isStandingKey = (key: string): key is CheckupKey => key in GUIDES;

/**
 * What to do, for an item that isn't done yet. The server's title states the goal ("UPnP is off"),
 * which reads as a contradiction next to "To do"; until it's done the row says the fix instead.
 */
const FIX_TITLE: Record<CheckupKey, string> = {
  ports: 'Turn off risky services',
  devices_reviewed: 'Review new devices',
  upnp: 'Turn off UPnP',
  admin_http: 'Protect the router settings page',
  dns: 'Check the router’s DNS settings',
  admin_password: 'Change the router’s admin password',
  wifi_encryption: 'Use WPA2-AES or WPA3 Wi-Fi',
  wps: 'Turn off WPS',
  firmware: 'Update the router’s firmware',
};

/** The row and sheet title: the goal once it's done, the fix until then. */
export function itemTitle(item: Pick<CheckupItem, 'key' | 'status' | 'title'>): string {
  if (item.status === 'done' || !isStandingKey(item.key)) return item.title;
  return FIX_TITLE[item.key];
}
