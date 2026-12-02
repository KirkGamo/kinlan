import { AccessibilityInfo, type HostInstance } from 'react-native';

/**
 * Moves the screen reader's focus to a view. `sendAccessibilityEvent` exists only on Android and
 * iOS; on the web the view is a DOM element, so it gets ordinary keyboard focus instead.
 */
export function moveFocus(view: HostInstance | null | undefined): void {
  if (!view) return;
  if (typeof AccessibilityInfo.sendAccessibilityEvent === 'function') {
    AccessibilityInfo.sendAccessibilityEvent(view, 'focus');
    return;
  }
  (view as unknown as { focus?: () => void }).focus?.();
}
