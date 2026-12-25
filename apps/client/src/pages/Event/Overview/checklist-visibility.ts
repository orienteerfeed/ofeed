/**
 * Whether the organizer hid the setup checklist on the overview. A UI
 * preference only (no personal or event data), kept per browser and event.
 */
const key = (eventId: string) => `ofeed:setup-checklist-hidden:${eventId}`;

export function readChecklistHidden(eventId: string): boolean {
  try {
    return window.localStorage.getItem(key(eventId)) === '1';
  } catch {
    // Storage blocked (private mode, policy): show the checklist.
    return false;
  }
}

export function writeChecklistHidden(eventId: string, hidden: boolean): void {
  try {
    if (hidden) window.localStorage.setItem(key(eventId), '1');
    else window.localStorage.removeItem(key(eventId));
  } catch (error: unknown) {
    // The preference then lasts only for this page view.
    console.warn('Could not store the checklist preference', error);
  }
}
