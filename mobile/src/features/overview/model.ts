/**
 * Turns a site summary into what the Overview shows: five status lights, one verdict and the
 * open problems (docs/design/briefs.md section 1; light mapping in docs/design/direction.md).
 * Pure functions, so every state can be reasoned about without a device.
 */
import type { SiteSummary } from '@/api/circles';
import type { ChipTone } from '@/components/ui';

/** Data older than this is stale: no green lights, and the verdict says the agent is offline. */
export const STALE_MS = 2 * 60_000;
/** A diagnose run lights DNS and Web for this long; after that they read "Not checked". */
export const DIAGNOSE_FRESH_MS = 60 * 60_000;
/** The agent checks DNS and Web every 5 minutes; a check counts for three of those. */
export const CHECK_FRESH_MS = 15 * 60_000;
/** Above this, internet latency reads as slow (the server's default alert threshold). */
export const SLOW_MS = 150;

export type LightState = 'pass' | 'warn' | 'fail' | 'unlit';
export type Light = { state: LightState; value: string };

export const LAYERS = [
  {
    name: 'Agent PC',
    title: 'Network adapter',
    layer: 'Physical / data link',
    what: 'The PC running the agent is on, has a network connection and reports in.',
  },
  {
    name: 'Router',
    title: 'Router (ARP and ping)',
    layer: 'Data link + network (LAN)',
    what: 'Your router answers on the local network. The agent pings it every few seconds.',
  },
  {
    name: 'Internet',
    title: 'Internet (your provider)',
    layer: 'Network (WAN)',
    what: 'Traffic leaves your router and reaches the internet: public servers answer ping.',
  },
  {
    name: 'DNS',
    title: 'Name lookup (DNS)',
    layer: 'Application (DNS)',
    what: 'Website names turn into addresses. The agent checks it every 5 minutes and in every diagnose.',
  },
  {
    name: 'Web',
    title: 'Secure web',
    layer: 'Transport + application',
    what: 'A secure connection to a website works (TCP port 443, then HTTPS). The agent checks it every 5 minutes and in every diagnose.',
  },
] as const;

export function isStale(summary: SiteSummary, now: number): boolean {
  if (summary.status === 'unreachable' || !summary.last_seen_at) return true;
  return now - Date.parse(summary.last_seen_at) > STALE_MS;
}

/** Latency in ms: no decimals above 10 ms, one below (briefs.md shared rules). */
export function ms(value: number | null | undefined): string {
  if (value == null) return '—';
  return value >= 10 ? `${Math.round(value)} ms` : `${value.toFixed(1)} ms`;
}

/** "09:41": a 24-hour clock with both digits, so 03:07 can't be read as an afternoon time. */
export function clock(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "Today 9:41" (or just "9:41" with `today` empty), else "Nov 16, 9:41". */
export function day(iso: string, today = 'Today'): string {
  const d = new Date(iso);
  if (d.toDateString() === new Date().toDateString()) return today ? `${today} ${clock(iso)}` : clock(iso);
  return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${clock(iso)}`;
}

/** "10 s ago", "3 min ago", "2 h ago". */
export function ago(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

export function lights(summary: SiteSummary, now: number): Light[] {
  const off: Light = { state: 'unlit', value: '—' };
  if (isStale(summary, now)) return [off, off, off, off, off];

  const pc: Light = { state: 'pass', value: 'Online' };

  const g = summary.gateway;
  const router: Light = !g ? off : g.ok ? { state: 'pass', value: ms(g.rtt_ms) } : { state: 'fail', value: 'No reply' };

  const i = summary.internet;
  const notChecked: Light = { state: 'unlit', value: 'Not checked' };
  let provider: Light;
  if (router.state === 'fail') provider = notChecked;
  else if (summary.open_outage_since || (i && !i.ok)) provider = { state: 'fail', value: 'No reply' };
  else if (!i) provider = off;
  else provider = { state: (i.rtt_ms ?? 0) > SLOW_MS ? 'warn' : 'pass', value: ms(i.rtt_ms) };

  // DNS and Web come from the agent's 5-minute checks (agent 1.2.0), else from a recent diagnose.
  const d = summary.last_diagnose;
  const fresh = d && now - Date.parse(d.finished_at) < DIAGNOSE_FRESH_MS;
  const fromDiagnose = (n: number): Light => {
    if (provider.state === 'fail' || provider.state === 'unlit' || !fresh) return notChecked;
    const step = d.steps.find((s) => s.n === n);
    if (!step || step.status === 'skipped') return notChecked;
    // step.ms is how long the check took, not latency, so a pass just reads OK.
    return step.status === 'pass' ? { state: 'pass', value: 'OK' } : { state: 'fail', value: 'Failing' };
  };

  const fromCheck = (sample: SiteSummary['dns'], n: number): Light => {
    if (provider.state === 'fail' || provider.state === 'unlit') return notChecked;
    if (sample && now - Date.parse(sample.ts) < CHECK_FRESH_MS) {
      return sample.ok ? { state: 'pass', value: ms(sample.rtt_ms) } : { state: 'fail', value: 'Failing' };
    }
    return fromDiagnose(n);
  };
  const dns = fromCheck(summary.dns, 5);
  // Without names the web check can't run, so a failing DNS leaves Web unchecked.
  const web = dns.state === 'fail' ? notChecked : fromCheck(summary.web, 6);
  return [pc, router, provider, dns, web];
}

export type Verdict = { tone: ChipTone; chip: string; title: string; text: string };

/** Why the agent is silent: a laptop carried elsewhere looks the same as one switched off. */
export function offlineText(site?: string): string {
  return `The PC running the agent is off, asleep or on another network. The lights come back when it’s on ${site ? `${site}’s` : 'this'} network again.`;
}

/** `site`: the site's name, for the offline text. */
export function verdict(summary: SiteSummary, now: number, lit: Light[] = lights(summary, now), site?: string): Verdict {
  if (isStale(summary, now)) {
    const seen = summary.last_seen_at ? `last seen ${day(summary.last_seen_at, '')}` : 'not seen yet';
    return {
      tone: 'neutral',
      chip: 'Offline',
      title: `Agent offline, ${seen}`,
      text: offlineText(site),
    };
  }
  const [, router, provider, dns, web] = lit;
  if (router.state === 'fail') {
    return {
      tone: 'down',
      chip: 'Down',
      title: 'Router not responding',
      text: 'The agent PC can’t reach your router. Check that the router is on and the agent PC is connected to it.',
    };
  }
  if (provider.state === 'fail') {
    const since = summary.open_outage_since ? ` since ${day(summary.open_outage_since, '')}` : '';
    return {
      tone: 'down',
      chip: 'Down',
      title: `Internet down${since}`,
      text: 'Your router is fine, but your internet provider isn’t responding.',
    };
  }
  if (dns.state === 'fail') {
    return {
      tone: 'down',
      chip: 'Down',
      title: 'Websites can’t be found',
      text: 'The internet works, but name lookup (DNS) is failing, so apps can’t find websites by name.',
    };
  }
  if (web.state === 'fail') {
    return {
      tone: 'down',
      chip: 'Down',
      title: 'Secure websites don’t open',
      text: 'Names resolve, but secure websites don’t open. A Wi-Fi sign-in page or a firewall may be blocking them.',
    };
  }
  if (provider.state === 'warn' || summary.status === 'degraded') {
    return {
      tone: 'new',
      chip: 'Degraded',
      title: 'Internet is slow',
      text: `Internet replies take ${provider.value}. Video calls and games may stutter.`,
    };
  }
  const live = `Router ${router.value}, internet ${provider.value}`;
  // Working now, but a D or F for the last 24 hours: say both, so the verdict never reads
  // "All good" above a failing grade (critique, Nov 29: "All good" over 20/100 F).
  if (POOR_GRADES.has(summary.grade)) {
    const today = summary.deductions.filter((d) => CONNECTION.has(d.factor)).map((d) => d.reason);
    return {
      tone: 'new',
      chip: `Grade ${summary.grade}, last 24 h`,
      title: 'Working now',
      text: [`${live} right now.`, ...(today.length ? today : [summary.grade_summary])].filter(Boolean).join(' '),
    };
  }
  // With the connection fine, the open problems below can only be new devices or open alerts.
  const somethingBelow = summary.needs_review > 0 || summary.open_alerts > 0;
  return {
    tone: 'ok',
    chip: 'Healthy',
    title: 'All good',
    text: `${live}. ${somethingBelow ? 'One thing to look at below.' : 'Nothing needs attention.'}`,
  };
}

/** Grades that mean the last 24 hours went badly, whatever the lights say now. */
const POOR_GRADES = new Set(['D', 'F']);
/** Deductions about the connection itself (the others, devices and ports, are open problems). */
const CONNECTION = new Set(['latency', 'loss', 'outages']);

export type Problem = {
  key: string;
  title: string;
  next: string;
  tone: ChipTone;
  chip: string;
  to: '/alerts' | '/devices';
};

/** Open problems, most urgent first. Empty when nothing needs attention. */
/** `manage`: an owner or admin. A viewer can't acknowledge or trust, so their next step is to read. */
export function problems(
  summary: SiteSummary,
  now: number,
  v: Verdict = verdict(summary, now),
  manage = true,
  site?: string,
): Problem[] {
  const out: Problem[] = [];
  if (isStale(summary, now)) {
    out.push({
      key: 'agent',
      title: 'The agent isn’t reporting',
      next: offlineText(site),
      tone: 'neutral',
      chip: 'Offline',
      to: '/alerts',
    });
  } else if (v.tone === 'down') {
    out.push({ key: 'outage', title: v.title, next: 'See what happened in Alerts.', tone: 'down', chip: 'Down', to: '/alerts' });
  }
  if (summary.needs_review > 0) {
    const n = summary.needs_review;
    out.push({
      key: 'review',
      title: `${n} new ${n === 1 ? 'device' : 'devices'} to review`,
      next: manage ? 'Say whose it is, or mark it as trusted.' : 'An admin can name them and mark them as trusted.',
      tone: 'new',
      chip: 'New',
      to: '/devices',
    });
  }
  // Alerts usually repeat the rows above (an outage, a new device), so they get a row of
  // their own only when nothing else explains them.
  const n = summary.open_alerts;
  if (out.length === 0 && n > 0) {
    out.push({
      key: 'alerts',
      title: `${n} open ${n === 1 ? 'alert' : 'alerts'}`,
      next: manage ? 'Read and acknowledge them in Alerts.' : 'Read them in Alerts.',
      tone: 'new',
      chip: 'Open',
      to: '/alerts',
    });
  }
  return out;
}
