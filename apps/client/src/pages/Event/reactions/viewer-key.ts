import { REACTION_VIEWER_HEADER, reactionViewerKeySchema } from '@repo/shared';

/**
 * Random per-device key used only to de-duplicate reactions. It is strictly necessary for the
 * requested feature (ePrivacy Art. 5(3) exemption) and deliberately separate from the session
 * `ofeed-device` id. Clearing storage or signing out resets it.
 */
export const REACTION_VIEWER_STORAGE_KEY = 'ofeed-reaction-viewer';

// Used only while persistent storage is unavailable (private mode, blocked storage), so one page
// load keeps a single identity instead of minting a new key per request.
let memoryKey: string | undefined;

export function getReactionViewerKey(
  storage: Storage | undefined = safeStorage()
): string {
  let existing: string | null | undefined;
  try {
    existing = storage?.getItem(REACTION_VIEWER_STORAGE_KEY);
  } catch {
    existing = undefined; // Reads can throw as well; fall back to the in-memory key.
  }
  if (existing && reactionViewerKeySchema.safeParse(existing).success)
    return existing;

  const created = memoryKey ?? crypto.randomUUID();
  try {
    if (!storage) throw new Error('storage unavailable');
    storage.setItem(REACTION_VIEWER_STORAGE_KEY, created);
    memoryKey = undefined;
  } catch {
    // Storage unavailable: keep the key in memory for this page load.
    memoryKey = created;
  }
  return created;
}

export function resetReactionViewerKey(
  storage: Storage | undefined = safeStorage()
): void {
  memoryKey = undefined;
  try {
    storage?.removeItem(REACTION_VIEWER_STORAGE_KEY);
  } catch {
    // Nothing persisted to reset when storage is unavailable.
  }
}

export const reactionViewerHeaders = (): Record<string, string> => ({
  [REACTION_VIEWER_HEADER]: getReactionViewerKey(),
});

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
