import { describe, expect, it, vi } from 'vitest';

const sonner = vi.hoisted(() => {
  const base = vi.fn(() => 'default-id');
  return Object.assign(base, {
    success: vi.fn(() => 'success-id'),
    error: vi.fn(() => 'error-id'),
    warning: vi.fn(() => 'warning-id'),
    info: vi.fn(() => 'info-id'),
  });
});
vi.mock('sonner', () => ({ toast: sonner }));

import { emailsStringToEmailArray, toast } from '@/utils';

describe('toast', () => {
  it.each([
    ['success', sonner.success, 'success-id'],
    ['error', sonner.error, 'error-id'],
    ['warning', sonner.warning, 'warning-id'],
    ['info', sonner.info, 'info-id'],
  ] as const)('routes the %s variant', (variant, target, id) => {
    expect(
      toast({ title: 'Saved', description: 'Done', variant, duration: 10 })
    ).toBe(id);
    expect(target).toHaveBeenCalledWith('Saved', {
      description: 'Done',
      duration: 10,
    });
  });

  it('uses the default toast and omits an empty description', () => {
    expect(toast({ title: 'Hello' })).toBe('default-id');
    expect(sonner).toHaveBeenCalledWith('Hello', {});
  });
});

describe('emailsStringToEmailArray', () => {
  it('splits, trims and drops empty entries', () => {
    expect(emailsStringToEmailArray(' a@b.cz, ,c@d.cz ,')).toEqual([
      'a@b.cz',
      'c@d.cz',
    ]);
  });

  it('returns an empty array for empty or non-string input', () => {
    expect(emailsStringToEmailArray('')).toEqual([]);
    expect(emailsStringToEmailArray(42 as unknown as string)).toEqual([]);
  });
});
