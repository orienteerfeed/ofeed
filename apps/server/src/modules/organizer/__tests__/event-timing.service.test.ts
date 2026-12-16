import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../access.service.js', () => ({
  requireEventPermission: vi.fn(),
}));

import { requireEventPermission } from '../access.service.js';
import {
  assertTimingPrecisionAllowed,
  getEventTimingSettings,
  setEventTimingPrecision,
} from '../event-timing.service.js';

const auth = { isAuthenticated: true as const, type: 'jwt' as const, userId: 1 };

type EventRow = {
  id: string;
  timingPrecision: 'SECONDS' | 'TENTHS' | 'HUNDREDTHS';
  rulesetId: string | null;
  rulesetVersion: string | null;
};

function database(event: EventRow) {
  const db = {
    $transaction: vi.fn(),
    auditLog: { create: vi.fn() },
    event: {
      findUniqueOrThrow: vi.fn().mockResolvedValue(event),
      update: vi.fn().mockImplementation(async ({ data }: { data: Partial<EventRow> }) => ({
        ...event,
        ...data,
      })),
    },
  };
  db.$transaction.mockImplementation(async (operation: (tx: typeof db) => unknown) =>
    operation(db),
  );
  return db;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireEventPermission).mockResolvedValue({
    userId: 1,
    eventId: 'e1',
    organizationId: null,
    subject: {
      userId: 1,
      platformRole: 'USER',
      organizationRoles: {},
      eventRoles: { e1: ['OWNER'] },
    },
    permissions: new Set(),
  } as never);
});

describe('event timing precision', () => {
  it('reports the current precision and what the ruleset allows', async () => {
    const db = database({
      id: 'e1',
      timingPrecision: 'SECONDS',
      rulesetId: 'cz-ob',
      rulesetVersion: '2026.1',
    });
    await expect(getEventTimingSettings(db as never, auth, 'e1')).resolves.toEqual({
      eventId: 'e1',
      precision: 'SECONDS',
      precisionMs: 1000,
      allowedPrecisions: ['SECONDS'],
      rulesetId: 'cz-ob',
      rulesetVersion: '2026.1',
    });
  });

  it.each([
    ['TENTHS', 100],
    ['HUNDREDTHS', 10],
    ['SECONDS', 1000],
  ] as const)('stores %s for events without federation rules', async (precision, precisionMs) => {
    const db = database({
      id: 'e1',
      timingPrecision: 'TENTHS',
      rulesetId: null,
      rulesetVersion: null,
    });
    const settings = await setEventTimingPrecision(db as never, auth, { eventId: 'e1', precision });
    expect(settings).toMatchObject({ precision, precisionMs });
    if (precision === 'TENTHS') {
      expect(db.event.update).not.toHaveBeenCalled();
      expect(db.auditLog.create).not.toHaveBeenCalled();
    } else {
      expect(db.event.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { timingPrecision: precision } }),
      );
      expect(db.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ action: 'event.timing.precision' }),
        }),
      );
    }
  });

  it('rejects tenths for a CZ OB event (rule 21.9: whole seconds)', async () => {
    const db = database({
      id: 'e1',
      timingPrecision: 'SECONDS',
      rulesetId: 'cz-ob',
      rulesetVersion: '2026.1',
    });
    await expect(
      setEventTimingPrecision(db as never, auth, { eventId: 'e1', precision: 'TENTHS' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(db.event.update).not.toHaveBeenCalled();
  });

  it('allows hundredths under the recreational ruleset', async () => {
    const db = database({
      id: 'e1',
      timingPrecision: 'SECONDS',
      rulesetId: 'recreational',
      rulesetVersion: '2026.1',
    });
    await expect(
      setEventTimingPrecision(db as never, auth, { eventId: 'e1', precision: 'HUNDREDTHS' }),
    ).resolves.toMatchObject({ precision: 'HUNDREDTHS', precisionMs: 10 });
  });

  it('rejects unknown precisions and requires event.update', async () => {
    const db = database({
      id: 'e1',
      timingPrecision: 'SECONDS',
      rulesetId: null,
      rulesetVersion: null,
    });
    await expect(
      setEventTimingPrecision(db as never, auth, { eventId: 'e1', precision: 'MILLISECONDS' }),
    ).rejects.toThrow(/Invalid timing precision/);
    await setEventTimingPrecision(db as never, auth, { eventId: 'e1', precision: 'TENTHS' });
    expect(requireEventPermission).toHaveBeenCalledWith(db, auth, 'e1', 'event.update');
  });

  it('checks REST event writes against the ruleset', () => {
    const czOb = { rulesetId: 'cz-ob', rulesetVersion: '2026.1' };
    expect(() => assertTimingPrecisionAllowed(czOb, 'HUNDREDTHS')).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
    expect(() => assertTimingPrecisionAllowed(czOb, 'SECONDS')).not.toThrow();
    expect(() =>
      assertTimingPrecisionAllowed({ rulesetId: null, rulesetVersion: null }, 'HUNDREDTHS'),
    ).not.toThrow();
  });
});
