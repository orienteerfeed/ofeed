import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../competitor/competitor-change.service.js', () => ({
  createCompetitorProtocolEntries: vi.fn(),
}));
import { createCompetitorProtocolEntries } from '../../competitor/competitor-change.service.js';
import { reevaluateCardPunchesAfter } from '../punch.service.js';

const at = (seconds: number) => new Date(Date.UTC(2026, 4, 17, 8, 0, seconds));
const punch = (controlCode: number, seconds: number) => ({
  id: 100 + controlCode,
  competitorId: 7,
  controlCode,
  punchTime: at(seconds),
  receipts: [{ id: 1, source: 'READOUT' }],
});

function fakeTx(status = 'MissingPunch') {
  const delivered = [punch(0, 0), punch(31, 300), punch(132, 700), punch(-1, 1800)];
  const split = {
    id: 9,
    controlCode: 132,
    competitor: { id: 7, classId: 3 },
  };
  return {
    event: {
      findUniqueOrThrow: vi.fn(async () => ({
        defaultStartMode: 'StartList',
        eventFormat: 'Standard',
        rulesetId: null,
        rulesetVersion: null,
        timingPrecision: 'SECONDS',
        dataSource: 'OFEED',
      })),
    },
    class: {
      findMany: vi.fn(async () => [
        {
          id: 3,
          startMode: null,
          course: {
            id: 1,
            name: 'A',
            length: null,
            climb: null,
            courseControls: ['31', '32'].map((controlCode, index) => ({
              controlCode,
              sequence: index + 2,
              type: 'CONTROL',
              randomOrder: false,
            })),
          },
          courseVariants: [],
        },
      ]),
    },
    control: { findMany: vi.fn(async (): Promise<unknown[]> => []) },
    resultDecision: { findMany: vi.fn(async () => []) },
    cardReadout: { findMany: vi.fn(async (): Promise<unknown[]> => []) },
    competitor: {
      findMany: vi.fn(async () => [
        {
          id: 7,
          classId: 3,
          bibNumber: null,
          status,
          startTime: at(0),
          finishTime: at(1800),
          time: 1800,
        },
      ]),
      update: vi.fn(),
    },
    punch: {
      findMany: vi.fn(async ({ include }: { include?: unknown }) =>
        include ? delivered : [{ controlCode: 132, split }],
      ),
    },
    split: { update: vi.fn() },
  };
}

const options = { eventId: 'e1', actorId: 5 };
const replaceUnit = (tx: ReturnType<typeof fakeTx>) => async () => {
  tx.control.findMany.mockResolvedValue([{ code: '32', alternativeCode: '132' }]);
};

beforeEach(() => vi.clearAllMocks());

describe('reevaluateCardPunchesAfter', () => {
  it('moves the split to the control and makes the result valid', async () => {
    const tx = fakeTx();
    const changes = await reevaluateCardPunchesAfter(tx as never, options, replaceUnit(tx));
    expect(tx.split.update).toHaveBeenCalledWith({ where: { id: 9 }, data: { controlCode: 32 } });
    expect(tx.competitor.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: expect.objectContaining({ status: 'OK' }),
    });
    expect(createCompetitorProtocolEntries).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ authorId: 5, competitorId: 7 }),
    );
    expect([...changes]).toEqual([[7, 3]]);
  });

  it('leaves an organizer status alone', async () => {
    const tx = fakeTx('Disqualified');
    await reevaluateCardPunchesAfter(tx as never, options, replaceUnit(tx));
    expect(tx.competitor.update).not.toHaveBeenCalled();
    expect(tx.split.update).toHaveBeenCalledOnce();
  });

  it('leaves results of web readouts to their own evaluation', async () => {
    const tx = fakeTx();
    tx.cardReadout.findMany.mockResolvedValue([{ competitorId: 7 }]);
    await reevaluateCardPunchesAfter(tx as never, options, replaceUnit(tx));
    expect(tx.competitor.update).not.toHaveBeenCalled();
  });

  it('changes nothing when the definition stays the same', async () => {
    const tx = fakeTx();
    const changes = await reevaluateCardPunchesAfter(tx as never, options, async () => undefined);
    expect(changes.size).toBe(0);
    expect(tx.split.update).not.toHaveBeenCalled();
  });
});
