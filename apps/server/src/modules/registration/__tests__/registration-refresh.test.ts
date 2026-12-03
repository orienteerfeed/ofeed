import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppPrismaClient } from '../../../db/prisma-client.js';
import { startRegistrationRefresh } from '../registration-refresh.js';
import { ensureRegistrationsSynchronized } from '../registration.service.js';

vi.mock('../registration.service.js', () => ({
  ensureRegistrationsSynchronized: vi.fn(),
}));

describe('registration refresh', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
  });

  it('checks all current-season sports periodically while an ORIS account is linked', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-25T12:00:00Z'));
    const findFirst = vi.fn().mockResolvedValueOnce(null).mockResolvedValue({ id: 'oris' });
    const db = { userIdentity: { findFirst } } as unknown as AppPrismaClient;
    const refresh = vi.mocked(ensureRegistrationsSynchronized);
    const report = vi.fn();
    refresh.mockRejectedValueOnce(new Error('upstream failure')).mockResolvedValue(true);
    const stop = startRegistrationRefresh(db, report);

    await vi.advanceTimersByTimeAsync(0);
    expect(refresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(refresh.mock.calls.map(([options]) => [options.sport, options.year])).toEqual([
      ['OB', 2026],
      ['LOB', 2026],
      ['MTBO', 2026],
      ['TRAIL', 2026],
    ]);
    expect(report).toHaveBeenCalledOnce();
    await stop();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(findFirst).toHaveBeenCalledTimes(2);
  });
});
