/**
 * One next step for each place the network can break, shared by Diagnose (per failed check) and
 * the Overview light sheets (per failing light), so both say the same thing.
 */
import { SLOW_MS } from '@/features/overview/model';

/** By diagnose step: 1 the agent PC, 2-3 the router, 4 the internet, 5 DNS, 6 secure web. */
export const NEXT: Record<number, string> = {
  1: 'Check the agent PC’s cable or Wi-Fi, then run the diagnose again.',
  2: 'Make sure the router is on and the agent PC is on the router’s Wi-Fi.',
  3: 'Move the agent PC closer to the router, or restart the router.',
  4: 'Your router is fine. Wait a few minutes, or call your internet provider.',
  5: 'Restart the router. If websites still don’t load, ask whoever set up the router to change its DNS servers.',
  6: 'If the Wi-Fi has a sign-in page, sign in. Otherwise check a firewall or web filter.',
};

/** The diagnose step each of the five lights stands for (the router light starts at step 2). */
const LIGHT_STEP = [1, 2, 4, 5, 6];

/** The next step for a failing light. */
export function nextForLight(index: number): string {
  return NEXT[LIGHT_STEP[index] ?? 0] ?? '';
}

/** What a slow (orange) internet light means, with its round-trip time ("38 ms"). */
export function slowText(value: string): string {
  return `Replies take ${value}; normal is under ${SLOW_MS} ms. Video calls may stutter.`;
}
