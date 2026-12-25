import { describe, expect, it } from 'vitest';
import {
  REACTION_VIEWER_STORAGE_KEY,
  getReactionViewerKey,
  resetReactionViewerKey,
} from '@/pages/Event/reactions/viewer-key';

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: key => void map.delete(key),
    clear: () => map.clear(),
    key: () => null,
    length: 0,
  };
}

describe('reaction viewer key', () => {
  it('creates a UUID once and reuses it', () => {
    const storage = memoryStorage();
    const first = getReactionViewerKey(storage);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(getReactionViewerKey(storage)).toBe(first);
  });

  it('replaces a malformed stored value', () => {
    const storage = memoryStorage();
    storage.setItem(REACTION_VIEWER_STORAGE_KEY, 'nope');
    expect(getReactionViewerKey(storage)).not.toBe('nope');
  });

  it('is reset on sign-out', () => {
    const storage = memoryStorage();
    const first = getReactionViewerKey(storage);
    resetReactionViewerKey(storage);
    expect(getReactionViewerKey(storage)).not.toBe(first);
  });

  describe('when storage is unavailable', () => {
    const throwingStorage = (): Storage => ({
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
      clear: () => undefined,
      key: () => null,
      length: 0,
    });

    it('keeps one key per page load instead of a new one per call', () => {
      resetReactionViewerKey(throwingStorage());
      const first = getReactionViewerKey(throwingStorage());
      expect(getReactionViewerKey(throwingStorage())).toBe(first);
      expect(getReactionViewerKey(throwingStorage())).toBe(first);
    });

    it('clears the in-memory key on reset', () => {
      const first = getReactionViewerKey(throwingStorage());
      resetReactionViewerKey(throwingStorage());
      expect(getReactionViewerKey(throwingStorage())).not.toBe(first);
    });
  });
});
