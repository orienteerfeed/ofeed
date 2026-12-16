import { CZ_OB_2026, RECREATIONAL_2026 } from '@repo/event-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../competitor/competitor-change.service.js', () => ({
  createCompetitorProtocolEntries: vi.fn(),
}));
import { createCompetitorProtocolEntries } from '../../competitor/competitor-change.service.js';
import { buildControlAliases } from '../../course/control-codes.js';
import {
  courseDefinition,
  evaluateCardPunches,
  evaluateReadout,
  projectReadoutResult,
  reevaluateReadoutsAfter,
  reprojectLatestReadout,
  restoreAfterVoid,
  type ReadoutCourseRow,
  type ReadoutEvaluationInput,
  type ReadoutEvidence,
} from '../readout-result.js';

const T0 = Date.UTC(2026, 4, 17, 8, 0, 0);
const at = (seconds: number) => T0 + seconds * 1000;

const course = (id: number, codes: Array<number | [number, 'random']>): ReadoutCourseRow => ({
  id,
  name: `Course ${id}`,
  length: 3200,
  climb: 90,
  courseControls: [
    { controlCode: 'S1', sequence: 1, type: 'START', randomOrder: false },
    ...codes.map((code, index) => ({
      controlCode: String(Array.isArray(code) ? code[0] : code),
      sequence: index + 2,
      type: 'CONTROL',
      randomOrder: Array.isArray(code),
    })),
    { controlCode: 'F1', sequence: codes.length + 2, type: 'FINISH', randomOrder: false },
  ],
});

const evidence = (
  punches: Array<[number, number]>,
  options: { start?: number | null; finish?: number | null } = {},
): ReadoutEvidence => ({
  start: options.start === null ? null : { timeMs: at(options.start ?? 0), ambiguous: false },
  finish: options.finish === null ? null : { timeMs: at(options.finish ?? 1800), ambiguous: false },
  check: null,
  punches: punches.map(([controlCode, seconds]) => ({
    controlCode,
    timeMs: at(seconds),
    ambiguous: false,
  })),
  truncated: false,
  precisionMs: 1000,
  rawEvidenceRef: null,
});

const input = (overrides: Partial<ReadoutEvaluationInput> = {}): ReadoutEvaluationInput => ({
  evidence: evidence([
    [31, 300],
    [32, 700],
    [33, 1200],
  ]),
  currentStatus: 'Inactive',
  scheduledStart: new Date(at(0)),
  startMode: 'INTERVAL',
  courses: [course(1, [31, 32, 33])],
  scoreFormat: false,
  ruleset: CZ_OB_2026,
  precision: 'SECONDS',
  decisions: [],
  ...overrides,
});

describe('evaluateReadout', () => {
  it('sets OK with the official time and splits', () => {
    const result = evaluateReadout(input());
    expect(result).toMatchObject({
      evaluatedStatus: 'OK',
      status: 'OK',
      statusKept: false,
      officialTimeMs: 1_800_000,
      course: { id: 1, name: 'Course 1' },
    });
    expect(
      result.splits.map((split) => [split.controlCode, split.cumulativeMs, split.state]),
    ).toEqual([
      [31, 300_000, 'OK'],
      [32, 700_000, 'OK'],
      [33, 1_200_000, 'OK'],
    ]);
    expect(result.splits[1]?.legMs).toBe(400_000);
  });

  it('sets MissingPunch and names the missing control', () => {
    const result = evaluateReadout(
      input({
        evidence: evidence([
          [31, 300],
          [33, 1200],
        ]),
      }),
    );
    expect(result.status).toBe('MissingPunch');
    expect(result.reasons).toContainEqual({
      code: 'MISSING_CONTROL',
      position: 2,
      controlCode: 32,
    });
    expect(result.splits[1]).toMatchObject({
      controlCode: 32,
      state: 'MISSING',
      cumulativeMs: null,
    });
  });

  it('sets DidNotFinish without a finish punch', () => {
    const result = evaluateReadout(input({ evidence: evidence([[31, 300]], { finish: null }) }));
    expect(result.status).toBe('DidNotFinish');
    expect(result.officialTimeMs).toBeNull();
    expect(result.reasons.map((reason) => reason.code)).toContain('MISSING_FINISH');
  });

  it('sets DidNotStart for an empty card', () => {
    const result = evaluateReadout(
      input({ evidence: evidence([], { start: null, finish: null }) }),
    );
    expect(result.status).toBe('DidNotStart');
    expect(result.reasons).toEqual([{ code: 'EMPTY_CARD' }]);
  });

  it('lets the card evidence replace an earlier DidNotStart', () => {
    expect(evaluateReadout(input({ currentStatus: 'DidNotStart' })).status).toBe('OK');
  });

  it.each(['NotCompeting', 'Disqualified', 'SportingWithdrawal'] as const)(
    'keeps the organizer status %s',
    (currentStatus) => {
      const result = evaluateReadout(input({ currentStatus }));
      expect(result.status).toBe(currentStatus);
      expect(result.statusKept).toBe(true);
      expect(result.officialTimeMs).toBe(1_800_000);
      expect(result.reasons).toContainEqual({ code: 'STATUS_KEPT' });
    },
  );

  it('applies referee decisions', () => {
    const accepted = evaluateReadout(
      input({
        evidence: evidence([
          [31, 300],
          [33, 1200],
        ]),
        decisions: [
          {
            decisionId: 'd1',
            actorId: '1',
            decidedAtMs: at(2000),
            reason: 'Control 32 was stolen',
            type: 'ACCEPT_MISSING_PUNCH',
            position: 2,
            controlCode: 32,
          },
        ],
      }),
    );
    expect(accepted.status).toBe('OK');
    expect(accepted.splits[1]?.state).toBe('ACCEPTED');
    const disqualified = evaluateReadout(
      input({
        decisions: [
          {
            decisionId: 'd2',
            actorId: '1',
            decidedAtMs: at(2000),
            reason: 'Rule 26.1',
            type: 'SET_STATUS',
            status: 'Disqualified',
          },
        ],
      }),
    );
    expect(disqualified.status).toBe('Disqualified');
  });

  it('chooses the course variant the competitor ran', () => {
    const result = evaluateReadout(
      input({
        courses: [course(1, [31, 34, 33]), course(2, [31, 32, 33])],
      }),
    );
    expect(result.course?.id).toBe(2);
    expect(result.status).toBe('OK');
  });

  it('accepts free-order controls in any order', () => {
    const definition = courseDefinition(course(1, [31, [32, 'random'], [33, 'random'], 34]));
    expect(definition.elements).toEqual([
      { code: 31 },
      { type: 'FREE_ORDER', codes: [32, 33] },
      { code: 34 },
    ]);
    const result = evaluateReadout(
      input({
        courses: [course(1, [31, [32, 'random'], [33, 'random'], 34])],
        evidence: evidence([
          [31, 300],
          [33, 600],
          [32, 900],
          [34, 1200],
        ]),
      }),
    );
    expect(result.status).toBe('OK');
  });

  it('reports a class without a course and still times the run', () => {
    const result = evaluateReadout(input({ courses: [], ruleset: RECREATIONAL_2026 }));
    expect(result.status).toBe('OK');
    expect(result.officialTimeMs).toBe(1_800_000);
    expect(result.reasons).toContainEqual({ code: 'NO_COURSE' });
    // The card order gives the splits; nothing counts as an extra punch.
    expect(result.extraPunches).toEqual([]);
    expect(
      result.splits.map((split) => [
        split.controlCode,
        split.legMs,
        split.cumulativeMs,
        split.state,
      ]),
    ).toEqual([
      [31, 300_000, 300_000, 'OK'],
      [32, 400_000, 700_000, 'OK'],
      [33, 500_000, 1_200_000, 'OK'],
    ]);
  });

  it('uses the start punch without a start list entry silently', () => {
    const result = evaluateReadout(input({ scheduledStart: null, startMode: 'PUNCHING' }));
    expect(result.status).toBe('OK');
    expect(result.reasons.map((reason) => reason.code)).not.toContain('NO_SCHEDULED_START');
    const interval = evaluateReadout(input({ scheduledStart: null }));
    expect(interval.reasons.map((reason) => reason.code)).not.toContain('NO_SCHEDULED_START');
  });
});

interface FakeControl {
  code: string;
  alternativeCode: string | null;
}

function fakeTx(overrides: { status?: string; dataSource?: string | null } = {}) {
  const competitor = {
    id: 7,
    classId: 3,
    bibNumber: 12,
    status: overrides.status ?? 'Inactive',
    startTime: new Date(at(0)),
    finishTime: null,
    time: null,
  };
  return {
    event: {
      findUniqueOrThrow: vi.fn(async () => ({
        defaultStartMode: 'StartList',
        eventFormat: 'Standard',
        rulesetId: null,
        rulesetVersion: null,
        timingPrecision: 'SECONDS',
        dataSource: overrides.dataSource === undefined ? 'ORIS' : overrides.dataSource,
      })),
    },
    class: {
      findMany: vi.fn(async () => [
        { id: 3, startMode: null, course: course(1, [31, 32, 33]), courseVariants: [] },
      ]),
    },
    control: { findMany: vi.fn(async (): Promise<FakeControl[]> => []) },
    competitor: {
      findMany: vi.fn(async () => [competitor]),
      findFirst: vi.fn(async () => competitor),
      update: vi.fn(),
    },
    resultDecision: { findMany: vi.fn(async () => []) },
    split: {
      deleteMany: vi.fn(),
      createMany: vi.fn(),
      findMany: vi.fn(async () => [{ controlCode: 31, time: 290 }]),
    },
    cardReadout: {
      findMany: vi.fn(async (): Promise<unknown[]> => []),
      findFirst: vi.fn(
        async (): Promise<unknown> => ({
          evidence: evidence([
            [31, 300],
            [33, 1200],
          ]),
        }),
      ),
    },
  };
}

beforeEach(() => vi.mocked(createCompetitorProtocolEntries).mockClear());

describe('alternative control codes', () => {
  const aliases = buildControlAliases([
    { code: '31', alternativeCode: null },
    { code: '32', alternativeCode: '132' },
    { code: '33', alternativeCode: null },
  ]);
  const run = (codes: number[]) =>
    evaluateReadout(
      input({
        aliases,
        evidence: evidence(codes.map((code, index) => [code, 300 + index * 400])),
      }),
    );

  it('counts a punch of the replacement unit as the control of the course', () => {
    const result = run([31, 132, 33]);
    expect(result.status).toBe('OK');
    expect(result.splits.map((split) => split.controlCode)).toEqual([31, 32, 33]);
    expect(result.extraPunches).toEqual([]);
  });

  it('keeps the original unit valid, also when both were punched', () => {
    expect(run([31, 32, 33]).status).toBe('OK');
    expect(run([31, 32, 132, 33]).status).toBe('OK');
  });

  it('still reports a control that neither unit recorded', () => {
    const result = run([31, 33]);
    expect(result.status).toBe('MissingPunch');
    expect(result.reasons).toContainEqual({
      code: 'MISSING_CONTROL',
      position: 2,
      controlCode: 32,
    });
  });

  it('leaves a code that belongs to a real control alone', () => {
    expect(
      buildControlAliases([
        { code: '32', alternativeCode: '33' },
        { code: '33', alternativeCode: null },
      ]).size,
    ).toBe(0);
  });
});

describe('reevaluateReadoutsAfter', () => {
  const options = { eventId: 'e1', actorId: 5 };
  const withReadout = (codes: number[], status = 'MissingPunch') => {
    const tx = fakeTx({ status, dataSource: 'OFEED' });
    tx.cardReadout.findMany.mockResolvedValue([
      {
        competitorId: 7,
        evidence: evidence(codes.map((code, index) => [code, 300 + index * 400])),
      },
      // An older readout of the same competitor is not the effective one.
      { competitorId: 7, evidence: evidence([]) },
    ]);
    return tx;
  };
  const replaceUnit = (tx: ReturnType<typeof fakeTx>) => async () => {
    tx.control.findMany.mockResolvedValue([{ code: '32', alternativeCode: '132' }]);
  };

  it('makes a stored result valid once the replacement unit is set', async () => {
    const tx = withReadout([31, 132, 33]);
    const changed = await reevaluateReadoutsAfter(tx as never, options, replaceUnit(tx));
    expect([...changed]).toEqual([[7, 3]]);
    expect(tx.competitor.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'OK', time: 1800 }) }),
    );
    expect(createCompetitorProtocolEntries).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ authorId: 5, competitorId: 7 }),
    );
  });

  it('does not touch a result the change does not concern', async () => {
    // Corrected by hand: the evaluation says OK before and after.
    const tx = withReadout([31, 32, 33], 'OverTime');
    const changed = await reevaluateReadoutsAfter(tx as never, options, replaceUnit(tx));
    expect(changed.size).toBe(0);
    expect(tx.competitor.update).not.toHaveBeenCalled();
  });

  it('keeps an organizer status while correcting the splits', async () => {
    const tx = withReadout([31, 132, 33], 'Disqualified');
    const changed = await reevaluateReadoutsAfter(tx as never, options, replaceUnit(tx));
    expect(changed.size).toBe(1);
    expect(tx.competitor.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'Disqualified' }) }),
    );
  });
});

describe('projectReadoutResult', () => {
  it('writes status, times and splits with protocol entries', async () => {
    const tx = fakeTx();
    const projection = await projectReadoutResult(tx as never, {
      eventId: 'e1',
      competitorId: 7,
      evidence: input().evidence as never,
      actorId: 5,
    });
    expect(projection?.written).toBe(true);
    expect(projection?.before).toEqual({
      status: 'Inactive',
      startTime: new Date(at(0)).toISOString(),
      finishTime: null,
      time: null,
      splits: [{ controlCode: 31, time: 290 }],
    });
    expect(tx.competitor.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: expect.objectContaining({
        status: 'OK',
        time: 1800,
        finishTime: new Date(at(1800)),
        startTime: new Date(at(0)),
      }),
    });
    expect(tx.split.deleteMany).toHaveBeenCalledWith({ where: { competitorId: 7 } });
    expect(tx.split.createMany).toHaveBeenCalledWith({
      data: [
        { competitorId: 7, controlCode: 31, time: 300 },
        { competitorId: 7, controlCode: 32, time: 700 },
        { competitorId: 7, controlCode: 33, time: 1200 },
      ],
    });
    expect(createCompetitorProtocolEntries).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ competitorId: 7, authorId: 5, origin: 'FINISH' }),
    );
  });

  it('records nothing when timing software owns the results', async () => {
    const tx = fakeTx({ dataSource: 'QUICKEVENT' });
    const projection = await projectReadoutResult(tx as never, {
      eventId: 'e1',
      competitorId: 7,
      evidence: input().evidence as never,
      actorId: 5,
    });
    expect(projection?.written).toBe(false);
    expect(projection?.evaluation.reasons).toContainEqual({ code: 'EXTERNAL_RESULTS' });
    expect(tx.competitor.update).not.toHaveBeenCalled();
    expect(tx.split.deleteMany).not.toHaveBeenCalled();
  });

  it('skips unreadable evidence', async () => {
    const tx = fakeTx();
    const projection = await projectReadoutResult(tx as never, {
      eventId: 'e1',
      competitorId: 7,
      evidence: { punches: 'nope' },
      actorId: 5,
    });
    expect(projection).toBeNull();
    expect(tx.competitor.update).not.toHaveBeenCalled();
  });

  it('re-evaluates the latest readout after a decision', async () => {
    const tx = fakeTx({ status: 'OK' });
    const projection = await reprojectLatestReadout(tx as never, {
      eventId: 'e1',
      competitorId: 7,
      actorId: 5,
    });
    expect(projection?.evaluation.status).toBe('MissingPunch');
    expect(tx.cardReadout.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { eventId: 'e1', competitorId: 7, status: { in: ['ASSIGNED', 'DUPLICATE'] } },
      }),
    );
  });
});

describe('restoreAfterVoid', () => {
  const snapshot = {
    status: 'DidNotStart',
    startTime: new Date(at(60)).toISOString(),
    finishTime: null,
    time: null,
    splits: [{ controlCode: 31, time: 250 }],
  };

  it('applies the previous readout when one is left', async () => {
    const tx = fakeTx({ status: 'OK' });
    const outcome = await restoreAfterVoid(tx as never, {
      eventId: 'e1',
      competitorId: 7,
      actorId: 5,
    });
    expect(outcome).toBe('REPROJECTED');
    expect(tx.competitor.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: expect.objectContaining({ status: 'MissingPunch' }),
    });
  });

  it('restores the result before the first readout', async () => {
    const tx = fakeTx({ status: 'OK' });
    tx.cardReadout.findFirst.mockResolvedValue(null);
    tx.cardReadout.findMany.mockResolvedValue([
      { resultBefore: snapshot },
      { resultBefore: { ...snapshot, status: 'OK' } },
    ]);
    const outcome = await restoreAfterVoid(tx as never, {
      eventId: 'e1',
      competitorId: 7,
      actorId: 5,
    });
    expect(outcome).toBe('RESTORED');
    expect(tx.cardReadout.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { eventId: 'e1', competitorId: 7 },
        orderBy: [{ readAt: 'asc' }, { createdAt: 'asc' }],
      }),
    );
    expect(tx.competitor.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: expect.objectContaining({
        status: 'DidNotStart',
        startTime: new Date(at(60)),
        finishTime: null,
        time: null,
      }),
    });
    expect(tx.split.deleteMany).toHaveBeenCalledWith({ where: { competitorId: 7 } });
    expect(tx.split.createMany).toHaveBeenCalledWith({
      data: [{ competitorId: 7, controlCode: 31, time: 250 }],
    });
    expect(createCompetitorProtocolEntries).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ competitorId: 7, origin: 'FINISH' }),
    );
  });

  it('keeps an organizer status while restoring the times', async () => {
    const tx = fakeTx({ status: 'NotCompeting' });
    tx.cardReadout.findFirst.mockResolvedValue(null);
    tx.cardReadout.findMany.mockResolvedValue([{ resultBefore: snapshot }]);
    await restoreAfterVoid(tx as never, { eventId: 'e1', competitorId: 7, actorId: 5 });
    expect(tx.competitor.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: expect.objectContaining({ status: 'NotCompeting', startTime: new Date(at(60)) }),
    });
  });

  it('changes nothing without a stored result', async () => {
    const tx = fakeTx();
    tx.cardReadout.findFirst.mockResolvedValue(null);
    tx.cardReadout.findMany.mockResolvedValue([
      { resultBefore: null },
      { resultBefore: { bad: 1 } },
    ]);
    const outcome = await restoreAfterVoid(tx as never, {
      eventId: 'e1',
      competitorId: 7,
      actorId: 5,
    });
    expect(outcome).toBe('UNCHANGED');
    expect(tx.competitor.update).not.toHaveBeenCalled();
  });
});

describe('evaluateCardPunches', () => {
  const punches = (codes: number[]) =>
    codes.map((controlCode, index) => ({
      controlCode,
      punchTime: new Date(at(300 + index * 450)),
    }));
  const run = (
    tx: ReturnType<typeof fakeTx>,
    options: Partial<Parameters<typeof evaluateCardPunches>[1]> = {},
  ) =>
    evaluateCardPunches(tx as never, {
      eventId: 'e1',
      competitorId: 7,
      start: new Date(at(0)),
      finish: new Date(at(1800)),
      punches: punches([31, 32, 33]),
      ...options,
    });

  it('gives OK for a complete run, whatever order the punches arrived in', async () => {
    const evaluation = await run(fakeTx(), { punches: punches([31, 32, 33]).reverse() });
    expect(evaluation).toMatchObject({ status: 'OK', officialTimeMs: 1_800_000 });
  });

  it('gives MissingPunch with the missing control', async () => {
    const evaluation = await run(fakeTx(), { punches: punches([31, 33]) });
    expect(evaluation?.status).toBe('MissingPunch');
    expect(evaluation?.reasons).toContainEqual({
      code: 'MISSING_CONTROL',
      position: 2,
      controlCode: 32,
    });
  });

  it.each(['NotCompeting', 'Disqualified', 'SportingWithdrawal'])('keeps %s', async (status) => {
    const evaluation = await run(fakeTx({ status }));
    expect(evaluation).toMatchObject({ status, statusKept: true });
  });

  it('ignores start and finish controls (codes 0 and below) as splits', async () => {
    const evaluation = await run(fakeTx(), {
      punches: [{ controlCode: 0, punchTime: new Date(at(0)) }, ...punches([31, 32, 33])],
    });
    expect(evaluation?.status).toBe('OK');
    expect(evaluation?.extraPunches).toEqual([]);
  });

  it('returns null for a competitor outside the event', async () => {
    const tx = fakeTx();
    tx.competitor.findMany.mockResolvedValue([]);
    expect(await run(tx)).toBeNull();
  });
});
