import { REACTION_VIEWER_HEADER, reactionViewerKeySchema } from '@repo/shared';

/**
 * Random per-device key used only to de-duplicate reactions. It is strictly necessary for the
 * requested feature (ePrivacy Art. 5(3) exemption) and deliberately separate from the session
 * `ofeed-device` id. Clearing storage or signing out resets it.
 */
export const REACTION_VIEWER_STORAGE_KEY = 'ofeed-reaction-viewer';

export function getReactionViewerKey(
  storage: Storage | undefined = safeStorage()
): string {
  const existing = storage?.getItem(REACTION_VIEWER_STORAGE_KEY);
  if (existing && reactionViewerKeySchema.safeParse(existing).success)
    return existing;
  const created = crypto.randomUUID();
  try {
    storage?.setItem(REACTION_VIEWER_STORAGE_KEY, created);
  } catch {
    // Storage may be unavailable (private mode); the key then lives for this page load only.
  }
  return created;
}

export function resetReactionViewerKey(
  storage: Storage | undefined = safeStorage()
): void {
  try {
    storage?.removeItem(REACTION_VIEWER_STORAGE_KEY);
  } catch {
    // Nothing to reset when storage is unavailable.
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
