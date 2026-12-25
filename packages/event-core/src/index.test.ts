import { describe, it, expect } from 'vitest';
import { EVENT_CORE_VERSION } from './index.js';
describe('pkg', () => {
  it('exports version', () => {
    expect(EVENT_CORE_VERSION).toBe('0.1.0');
  });
});
