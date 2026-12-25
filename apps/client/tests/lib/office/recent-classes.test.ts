import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  loadRecentClasses,
  QUICK_CLASS_LIMIT,
  rememberClass,
} from '@/lib/office/recent-classes';

const storage = window.localStorage;

describe('recent classes', () => {
  beforeEach(() => storage.clear());

  it('puts the last class first without repeating it', () => {
    for (const id of [1, 2, 3, 1]) rememberClass(storage, 'race', id);
    expect(loadRecentClasses(storage, 'race')).toEqual([1, 3, 2]);
    expect(loadRecentClasses(storage, 'other')).toEqual([]);
  });

  it('keeps a limited number', () => {
    for (let id = 1; id <= 10; id++) rememberClass(storage, 'race', id);
    const classes = loadRecentClasses(storage, 'race');
    expect(classes).toHaveLength(QUICK_CLASS_LIMIT);
    expect(classes[0]).toBe(10);
  });

  it('survives unreadable and blocked storage', () => {
    storage.setItem('ofeed:office-classes:race', '{');
    expect(loadRecentClasses(storage, 'race')).toEqual([]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const blocked = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {},
    };
    expect(rememberClass(blocked, 'race', 5)).toEqual([5]);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});
