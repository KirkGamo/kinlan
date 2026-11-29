/**
 * Web build: expo-secure-store has no web support (SDK 58 docs), so the session uses the
 * browser's localStorage. Access tokens last 15 minutes and refresh tokens rotate on every use
 * (a stolen, reused one signs every session out), which limits what a leaked value is worth.
 */
const KEY = 'kinlan.session';

export async function readSession(): Promise<string | null> {
  try {
    return globalThis.localStorage?.getItem(KEY) ?? null;
  } catch {
    return null; // private mode or blocked storage: behave as signed out
  }
}

export async function writeSession(value: string | null): Promise<void> {
  try {
    if (value === null) globalThis.localStorage?.removeItem(KEY);
    else globalThis.localStorage?.setItem(KEY, value);
  } catch {
    // storage blocked: the session lasts only for this page
  }
}

/**
 * Another tab signed in, rotated the pair or signed out: the browser fires `storage` in every
 * other tab, so each one keeps using the latest pair instead of a refresh token already spent.
 */
export function watchSession(onChange: (value: string | null) => void): () => void {
  if (typeof window === 'undefined') return () => undefined; // static rendering
  const handle = (event: StorageEvent) => {
    if (event.key === null) onChange(null); // localStorage.clear()
    else if (event.key === KEY) onChange(event.newValue);
  };
  window.addEventListener('storage', handle);
  return () => window.removeEventListener('storage', handle);
}
