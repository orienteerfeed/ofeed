import { describe, expect, it, vi } from 'vitest';

import type { AppPrismaClient } from '../../../db/prisma-client.js';
import { deviceConnections, liveDeviceStatus } from '../live-status.service.js';

const now = new Date('2026-12-20T08:00:00Z');
const ago = (seconds: number) => new Date(now.getTime() - seconds * 1000);
const monitoring = { startedAt: ago(3600), until: new Date('2026-12-20T20:00:00Z') };
const session = { state: 'running', startedAt: ago(600), until: monitoring.until };
const device = (overrides: Partial<Parameters<typeof liveDeviceStatus>[0]> = {}) => ({
  revokedAt: null,
  systemDeviceId: null,
  lastSeenAt: ago(10),
  intervalSeconds: 10,
  ...overrides,
});

describe('liveDeviceStatus', () => {
  it('follows the age of the last report', () => {
    const status = (seconds: number) =>
      liveDeviceStatus(device({ lastSeenAt: ago(seconds) }), monitoring, null, now);
    expect([status(20), status(40), status(41)]).toEqual(['online', 'delayed', 'offline']);
  });

  it('ignores reports from before the monitoring window', () => {
    expect(liveDeviceStatus(device({ lastSeenAt: ago(3601) }), monitoring, null, now)).toBe(
      'waiting',
    );
    expect(liveDeviceStatus(device(), null, null, now)).toBe('stopped');
  });

  it('needs an active session for system devices', () => {
    const system = device({ systemDeviceId: 's1' });
    expect(liveDeviceStatus(system, monitoring, null, now)).toBe('stopped');
    expect(liveDeviceStatus(system, monitoring, session, now)).toBe('online');
    expect(liveDeviceStatus({ ...system, lastSeenAt: ago(700) }, monitoring, session, now)).toBe(
      'waiting',
    );
    expect(liveDeviceStatus(device({ revokedAt: now }), monitoring, session, now)).toBe('stopped');
  });
});

describe('deviceConnections', () => {
  it('reads only devices in use and returns their connection', async () => {
    const findMany = vi.fn(async () => [device(), device({ lastSeenAt: null })]);
    const db = {
      liveDevice: { findMany },
      liveMonitoring: { findUnique: vi.fn(async () => monitoring) },
      yarocSession: { findUnique: vi.fn(async () => null) },
    } as unknown as AppPrismaClient;
    expect(await deviceConnections(db, 'e1', now)).toEqual([
      { lastSeenAt: ago(10), status: 'online' },
      { lastSeenAt: null, status: 'waiting' },
    ]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ eventId: 'e1', revokedAt: null }),
      }),
    );
  });
});
