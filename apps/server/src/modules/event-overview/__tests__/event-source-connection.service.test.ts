import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../organizer/access.service.js', () => ({ requireEventPermission: vi.fn() }));

import type { AppPrismaClient } from '../../../db/prisma-client.js';
import { AuthzError } from '../../../utils/authz.js';
import { requireEventPermission } from '../../organizer/access.service.js';
import { getEventSourceConnection } from '../event-source-connection.service.js';

const auth = { isAuthenticated: true as const, type: 'jwt' as const, userId: 1 };
const now = new Date('2026-12-10T09:00:00Z');
type Row = Record<string, unknown>;

let event: Row | null;
const db = {
  event: { findUnique: vi.fn(async () => event) },
  eventPassword: {
    findUnique: vi.fn(async () => ({
      expiresAt: new Date('2026-12-12T00:00:00Z'),
      password: 'never-returned',
    })),
  },
  eventMeosBinding: { findUnique: vi.fn(async () => null) },
  eventImportState: {
    findMany: vi.fn(
      async (): Promise<Row[]> => [
        {
          sourceType: 'IOF_XML',
          payloadType: 'ResultList',
          lastSuccessfulImportAt: new Date('2026-12-09T10:00:00Z'),
          successCount: 4,
        },
      ],
    ),
  },
  externalSyncRun: { findFirst: vi.fn(async () => null) },
  class: { count: vi.fn(async () => 12) },
  competitor: {
    count: vi.fn(async ({ where }: { where: Row }) => (where.finishTime ? 80 : 210)),
  },
};
const load = (eventId = 'e1') =>
  getEventSourceConnection(db as unknown as AppPrismaClient, auth, eventId, now);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireEventPermission).mockResolvedValue({
    permissions: new Set(['event.read']),
  } as never);
  event = { id: 'e1', dataSource: 'QUICKEVENT' };
});

describe('getEventSourceConnection', () => {
  it('needs event.read on the requested event', async () => {
    await load();
    expect(requireEventPermission).toHaveBeenCalledWith(db, auth, 'e1', 'event.read');
  });

  it('refuses another event the user cannot read before loading anything', async () => {
    vi.mocked(requireEventPermission).mockRejectedValue(new AuthzError('Event not found', 404));
    await expect(load('foreign')).rejects.toThrow('Event not found');
    expect(db.event.findUnique).not.toHaveBeenCalled();
    expect(db.eventPassword.findUnique).not.toHaveBeenCalled();
  });

  it('reports evidence only and never the event password', async () => {
    const result = await load();
    expect(result).toMatchObject({
      source: 'QUICKEVENT',
      connection: 'QUICKEVENT',
      credentialsConfigured: true,
      credentialsExpireAt: new Date('2026-12-12T00:00:00Z'),
      meosBindingConfigured: false,
      lastPayloadType: 'ResultList',
      lastReceivedAt: new Date('2026-12-09T10:00:00Z'),
      classes: 12,
      competitors: 210,
      competitorsWithResult: 80,
    });
    expect(JSON.stringify(result)).not.toContain('never-returned');
    expect(db.eventPassword.findUnique).toHaveBeenCalledWith({
      where: { eventId: 'e1' },
      select: { expiresAt: true },
    });
  });

  it('reads only the documents of the source channel', async () => {
    event = { id: 'e1', dataSource: 'MEOS' };
    await load();
    expect(db.eventImportState.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ sourceType: 'MEOS' }) }),
    );
    event = { id: 'e1', dataSource: 'OFEED' };
    db.eventImportState.findMany.mockClear();
    const ofeed = await load();
    expect(db.eventImportState.findMany).not.toHaveBeenCalled();
    expect(ofeed.received).toEqual([]);
  });

  it('treats an expired password as not configured', async () => {
    db.eventPassword.findUnique.mockResolvedValueOnce({
      expiresAt: new Date('2026-12-01T00:00:00Z'),
      password: 'x',
    });
    expect((await load()).credentialsConfigured).toBe(false);
  });

  it('reports a missing event', async () => {
    event = null;
    await expect(load()).rejects.toThrow('Event not found');
  });
});
