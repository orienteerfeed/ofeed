import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../organizer/access.service.js', () => ({
  requireEventPermission: vi.fn(),
}));

import type { AppPrismaClient } from '../../../db/prisma-client.js';
import { AuthzError, type AuthzAuthContext } from '../../../utils/authz.js';
import { requireEventPermission } from '../../organizer/access.service.js';
import { getReadoutReceipt, listReadouts } from '../readouts.service.js';

const auth: AuthzAuthContext = { isAuthenticated: true, type: 'jwt', userId: 7 };

function db(rows: unknown[], competitors: unknown[]) {
  return {
    cardReadout: { findMany: vi.fn().mockResolvedValue(rows) },
    competitor: { findMany: vi.fn().mockResolvedValue(competitors) },
  };
}

const row = (overrides: Record<string, unknown>) => ({
  id: 'r1',
  commandId: '00000000-0000-4000-8000-000000000001',
  transponderId: 'si:8001234',
  deviceId: 'web-1',
  readAt: new Date('2026-12-12T10:00:00.000Z'),
  status: 'ASSIGNED',
  evidence: { punches: [{}, {}, {}] },
  competitorId: 11,
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireEventPermission).mockResolvedValue({} as never);
});

describe('listReadouts', () => {
  it('requires results.read and returns readouts with competitor and punch count', async () => {
    const fake = db(
      [row({}), row({ id: 'r2', status: 'UNKNOWN_CARD', competitorId: null, evidence: null })],
      [
        {
          id: 11,
          firstname: 'Jana',
          lastname: 'Nováková',
          registration: 'ABC1234',
          status: 'MissingPunch',
          time: 1830,
          class: { name: 'D21' },
        },
      ],
    );
    const result = await listReadouts(fake as unknown as AppPrismaClient, auth, 'e1', {
      limit: 500,
      status: undefined,
    });
    expect(requireEventPermission).toHaveBeenCalledWith(fake, auth, 'e1', 'results.read');
    expect(fake.cardReadout.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { eventId: 'e1', status: { not: 'VOIDED' } },
        take: 200,
      }),
    );
    expect(fake.competitor.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: [11] }, class: { eventId: 'e1' } } }),
    );
    expect(result).toEqual([
      expect.objectContaining({
        id: 'r1',
        punchCount: 3,
        readAt: '2026-12-12T10:00:00.000Z',
        competitor: {
          id: 11,
          firstname: 'Jana',
          lastname: 'Nováková',
          registration: 'ABC1234',
          className: 'D21',
          status: 'MissingPunch',
          time: 1830,
        },
      }),
      expect.objectContaining({
        id: 'r2',
        status: 'UNKNOWN_CARD',
        punchCount: 0,
        competitor: null,
      }),
    ]);
    expect(result[0]).not.toHaveProperty('evidence');
  });

  it('filters by status and skips the competitor query when nothing is assigned', async () => {
    const fake = db([row({ status: 'AMBIGUOUS', competitorId: null })], []);
    await listReadouts(fake as unknown as AppPrismaClient, auth, 'e1', {
      limit: 0,
      status: 'AMBIGUOUS',
    });
    expect(fake.cardReadout.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { eventId: 'e1', status: 'AMBIGUOUS' }, take: 1 }),
    );
    expect(fake.competitor.findMany).not.toHaveBeenCalled();
  });

  it('propagates authorization failures', async () => {
    vi.mocked(requireEventPermission).mockRejectedValue(new AuthzError('Forbidden', 403));
    await expect(
      listReadouts(db([], []) as unknown as AppPrismaClient, auth, 'e1', { limit: 10 }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});

const T0 = Date.UTC(2026, 4, 17, 8, 0, 0);
const at = (seconds: number) => T0 + seconds * 1000;
const cardEvidence = {
  start: { timeMs: at(0), ambiguous: false },
  finish: { timeMs: at(1800), ambiguous: false },
  check: null,
  punches: [
    { controlCode: 31, timeMs: at(300), ambiguous: false },
    { controlCode: 33, timeMs: at(1200), ambiguous: false },
  ],
  truncated: false,
  precisionMs: 1000,
  rawEvidenceRef: null,
};

function receiptDb(competitor: Record<string, unknown> | null, dataSource: string | null = 'ORIS') {
  const readout = {
    id: 'r1',
    commandId: '00000000-0000-4000-8000-000000000001',
    transponderId: 'si:8001234',
    readAt: new Date(at(1900)),
    status: competitor ? 'ASSIGNED' : 'UNKNOWN_CARD',
    evidence: cardEvidence,
    competitorId: competitor ? 11 : null,
    event: { timezone: 'Europe/Prague', dataSource },
  };
  const evaluationRow = {
    id: 11,
    classId: 3,
    bibNumber: 12,
    status: competitor?.status ?? 'Inactive',
    startTime: new Date(at(0)),
    finishTime: null,
    time: null,
  };
  const courseControls = [31, 32, 33].map((code, index) => ({
    controlCode: String(code),
    sequence: index + 1,
    type: 'CONTROL',
    randomOrder: false,
  }));
  return {
    cardReadout: { findFirst: vi.fn().mockResolvedValue(readout) },
    competitor: {
      findFirst: vi.fn().mockResolvedValue(competitor),
      // The evaluation context asks by ids, the comparison by class and status.
      findMany: vi.fn(async ({ where }: { where: { status?: string } }) =>
        where.status === 'OK'
          ? [
              { id: 21, time: 1700 },
              { id: 22, time: 1750 },
            ]
          : [evaluationRow],
      ),
      count: vi.fn(async ({ where }: { where: { finishTime?: unknown } }) =>
        where.finishTime ? 14 : 2,
      ),
      aggregate: vi.fn().mockResolvedValue({ _min: { time: 1700 } }),
    },
    event: {
      findUniqueOrThrow: vi.fn().mockResolvedValue({
        defaultStartMode: 'StartList',
        eventFormat: 'Standard',
        rulesetId: null,
        rulesetVersion: null,
        timingPrecision: 'SECONDS',
        dataSource,
      }),
    },
    class: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 3,
          startMode: null,
          course: { id: 1, name: 'A', length: 3200, climb: 90, courseControls },
          courseVariants: [],
        },
      ]),
    },
    control: { findMany: vi.fn().mockResolvedValue([]) },
    split: { findMany: vi.fn().mockResolvedValue([]) },
    eventRentalCard: { findUnique: vi.fn().mockResolvedValue(null) },
    resultDecision: { findMany: vi.fn().mockResolvedValue([]) },
  };
}

const assigned = (status: string, time: number | null) => ({
  id: 11,
  firstname: 'Jana',
  lastname: 'Nováková',
  registration: 'ABC1234',
  bibNumber: 12,
  classId: 3,
  status,
  time,
  organisation: { name: 'K.O.B. Choceň' },
  class: { name: 'D21' },
});

describe('getReadoutReceipt', () => {
  it('explains a missing punch with the control code', async () => {
    const fake = receiptDb(assigned('MissingPunch', 1800));
    const receipt = await getReadoutReceipt(fake as unknown as AppPrismaClient, auth, 'e1', 'r1');
    expect(requireEventPermission).toHaveBeenCalledWith(fake, auth, 'e1', 'results.read');
    expect(receipt.result).toMatchObject({
      status: 'MissingPunch',
      evaluatedStatus: 'MissingPunch',
      resultsWritten: true,
      officialTimeMs: 1_800_000,
      position: null,
      course: { name: 'A' },
    });
    expect(receipt.result?.reasons).toContainEqual({
      code: 'MISSING_CONTROL',
      position: 2,
      controlCode: 32,
    });
    expect(receipt.result?.splits.map((split) => split.state)).toEqual(['OK', 'MISSING', 'OK']);
    expect(receipt.card?.punches).toHaveLength(2);
    expect(receipt.competitor).toMatchObject({ organisation: 'K.O.B. Choceň', className: 'D21' });
  });

  it('shows a punch of the replacement unit as the control of the course', async () => {
    const fake = receiptDb(assigned('OK', 1800));
    const readout = await fake.cardReadout.findFirst();
    readout.evidence = {
      ...cardEvidence,
      punches: [
        cardEvidence.punches[0],
        { controlCode: 132, timeMs: at(800), ambiguous: false },
        cardEvidence.punches[1],
      ],
    };
    fake.control.findMany.mockResolvedValue([{ code: '32', alternativeCode: '132' }]);
    const receipt = await getReadoutReceipt(fake as unknown as AppPrismaClient, auth, 'e1', 'r1');
    expect(receipt.result?.evaluatedStatus).toBe('OK');
    expect(receipt.result?.splits.map((split) => split.controlCode)).toEqual([31, 32, 33]);
    // The card still says which unit was punched.
    expect(receipt.card?.punches.map((punch) => punch.controlCode)).toEqual([31, 132, 33]);
  });

  it('gives the place and time behind of an OK result', async () => {
    const fake = receiptDb(assigned('OK', 1800));
    const receipt = await getReadoutReceipt(fake as unknown as AppPrismaClient, auth, 'e1', 'r1');
    expect(receipt.result).toMatchObject({ position: 3, behindMs: 100_000 });
    expect(fake.competitor.count).toHaveBeenCalledWith({
      where: { classId: 3, status: 'OK', time: { lt: 1800 } },
    });
  });

  it('compares the splits with the OK results of the class', async () => {
    const fake = receiptDb(assigned('OK', 1800));
    const readout = await fake.cardReadout.findFirst();
    readout.evidence = {
      ...cardEvidence,
      cardType: 'SIAC',
      battery: { voltageMv: 2980, low: false, batteryDate: '2024-02-12' },
      punches: [
        cardEvidence.punches[0],
        { controlCode: 32, timeMs: at(800), ambiguous: false },
        cardEvidence.punches[1],
      ],
    };
    const row = (competitorId: number, controlCode: number, time: number) => ({
      competitorId,
      controlCode,
      time,
    });
    fake.split.findMany.mockResolvedValue([
      row(21, 31, 250),
      row(22, 31, 320),
      row(21, 32, 760),
      row(22, 32, 810),
      row(21, 33, 1150),
      row(22, 33, 1190),
    ]);
    fake.eventRentalCard.findUnique.mockResolvedValue({ active: true });
    const receipt = await getReadoutReceipt(fake as unknown as AppPrismaClient, auth, 'e1', 'r1');

    expect(receipt.result).toMatchObject({
      finishedCount: 14,
      splits: [
        { place: 2, legPlace: 2, legLossMs: 50_000 },
        { place: 2, legPlace: 2, legLossMs: 10_000 },
        { place: 3, legPlace: 3, legLossMs: 20_000 },
      ],
      finishLeg: { legMs: 600_000, legPlace: 3, legLossMs: 50_000 },
      lossToBestSplitsMs: 130_000,
      // 1800 s over 3.2 km.
      paceMsPerKm: 562_500,
    });
    expect(receipt.rentalCard).toBe(true);
    expect(receipt.card).toMatchObject({
      cardType: 'SIAC',
      battery: { voltageMv: 2980, low: false, batteryDate: '2024-02-12' },
    });
    expect(fake.split.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { competitor: { classId: 3, status: 'OK', time: { not: null }, id: { not: 11 } } },
      }),
    );
    expect(fake.eventRentalCard.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { eventId_cardNumber: { eventId: 'e1', cardNumber: 8001234 } },
      }),
    );
  });

  it('says when timing software owns the results', async () => {
    const fake = receiptDb(assigned('Inactive', null), 'MEOS');
    const receipt = await getReadoutReceipt(fake as unknown as AppPrismaClient, auth, 'e1', 'r1');
    expect(receipt.result?.resultsWritten).toBe(false);
    expect(receipt.result?.reasons).toContainEqual({ code: 'EXTERNAL_RESULTS' });
  });

  it('shows the card content of an unknown card', async () => {
    const fake = receiptDb(null);
    const receipt = await getReadoutReceipt(fake as unknown as AppPrismaClient, auth, 'e1', 'r1');
    expect(receipt.competitor).toBeNull();
    expect(receipt.result).toBeNull();
    expect(receipt.card).toMatchObject({
      startMs: at(0),
      finishMs: at(1800),
      cardType: null,
      battery: null,
    });
    expect(receipt.rentalCard).toBe(false);
    expect(fake.split.findMany).not.toHaveBeenCalled();
  });

  it('hides readouts of other events', async () => {
    const fake = receiptDb(null);
    fake.cardReadout.findFirst.mockResolvedValue(null);
    await expect(
      getReadoutReceipt(fake as unknown as AppPrismaClient, auth, 'e1', 'missing'),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(fake.cardReadout.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { eventId: 'e1', OR: [{ id: 'missing' }, { commandId: 'missing' }] },
      }),
    );
  });
});
