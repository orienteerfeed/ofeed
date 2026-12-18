import { describe, expect, it } from 'vitest';
import { cn } from '@/lib/utils';

describe('cn', () => {
  it('joins truthy class names and resolves Tailwind conflicts', () => {
    expect(cn('a', false, undefined, 'b')).toBe('a b');
    expect(cn('p-2', 'p-4')).toBe('p-4');
    expect(cn({ hidden: true, block: false })).toBe('hidden');
  });
});
