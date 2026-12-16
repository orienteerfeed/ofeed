import { z } from 'zod';

import type { KeyValueStorage } from './cashdesk-store';

/**
 * Classes used last at this desk, newest first, for the quick actions. Only
 * class ids are stored, no personal data.
 */
export const QUICK_CLASS_LIMIT = 6;

const storedSchema = z.array(z.number().int().positive());
const storageKey = (eventId: string) => `ofeed:office-classes:${eventId}`;

export function loadRecentClasses(
  storage: KeyValueStorage,
  eventId: string
): number[] {
  const raw = storage.getItem(storageKey(eventId));
  if (raw === null) return [];
  try {
    const parsed = storedSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data.slice(0, QUICK_CLASS_LIMIT) : [];
  } catch {
    return []; // unreadable: start again
  }
}

/** Puts the class first and returns the new list. */
export function rememberClass(
  storage: KeyValueStorage,
  eventId: string,
  classId: number
): number[] {
  const next = [
    classId,
    ...loadRecentClasses(storage, eventId).filter(id => id !== classId),
  ].slice(0, QUICK_CLASS_LIMIT);
  try {
    storage.setItem(storageKey(eventId), JSON.stringify(next));
  } catch (cause) {
    // A full or blocked storage must not stop the desk.
    console.warn('The last used classes could not be stored', cause);
  }
  return next;
}
