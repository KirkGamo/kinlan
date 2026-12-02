/**
 * Rotation for the full-screen map only: the rest of the app stays portrait (app.json). On the
 * web there's no orientation API; the map follows the window. An APK built before
 * expo-screen-orientation was added has no native module, so the map just stays portrait there.
 */
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

type Orientation = typeof import('expo-screen-orientation');

const native = Platform.OS === 'web' ? null : requireOptionalNativeModule('ExpoScreenOrientation');
// The JS wrapper throws on import without its native module, so it loads only when that's present.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const orientation: Orientation | null = native ? (require('expo-screen-orientation') as Orientation) : null;

/** Let the phone turn the screen (the full-screen map is open). */
export function allowRotation(): void {
  orientation?.unlockAsync().catch(() => undefined);
}

/** Back to portrait (the map closed). */
export function lockPortrait(): void {
  orientation?.lockAsync(orientation.OrientationLock.PORTRAIT_UP).catch(() => undefined);
}
