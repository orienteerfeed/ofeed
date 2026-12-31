import { describe, expect, it } from 'vitest';

import {
  compareAcrossClasses,
  courseLegKeys,
  resolveRun,
  type CoursePathControl,
  type CrossClassRunInput,
} from '../cross-class.js';

type Points = Array<number | string>;

/** `S…` start, `F…` finish, `X…` crossing point, numbers are controls. */
const course = (points: Points): CoursePathControl[] =>
  points.map((point) => {
    const code = String(point);
    const type = code.startsWith('S')
      ? 'START'
      : code.startsWith('F')
        ? 'FINISH'
        : code.startsWith('X')
          ? 'CROSSING_POINT'
          : 'CONTROL';
    return { code, type, randomOrder: false };
  });

const splits = (entries: Array<[number, number | null]>) =>
  entries.map(([controlCode, time]) => ({ controlCode, time }));

const run = (
  path: Points | null,
  entries: Array<[number, number | null]>,
  options: Partial<CrossClassRunInput> = {},
) =>
  resolveRun({
    status: 'OK',
    time: (entries.at(-1)?.[1] ?? 0) + 10,
    splits: splits(entries),
    courses: path ? [course(path)] : [],
    controlsCount: null,
    startName: null,
    ...options,
  });

const compare = (...results: Array<ReturnType<typeof run>>) =>
  compareAcrossClasses(results.map((result, index) => ({ id: index + 1, result })));

const names = (result: ReturnType<typeof compare>) =>
  result.legs.map((leg) => `${leg.from}>${leg.to}`);

const h21 = run(
  ['S1', 31, 45, 52, 63, 'F1'],
  [
    [31, 100],
    [45, 230],
    [52, 300],
    [63, 492],
  ],
);

describe('cross-class legs', () => {
  it('matches legs at different positions of courses of different length', () => {
    const h35 = run(
      ['S1', 40, 31, 45, 70, 'F1'],
      [
        [40, 50],
        [31, 120],
        [45, 242],
        [70, 300],
      ],
    );
    const result = compare(h21, h35);
    expect(names(result)).toEqual(['31>45']);
    expect(result.legs[0]).toMatchObject({ number: 2, sharedByAll: true });
    expect(result.legs[0]!.cells[1]).toMatchObject({
      duration: 122,
      rank: 1,
      diffToReference: -8,
    });
    expect(result.legs[0]!.cells[1]!.ratioToReference).toBeCloseTo(-8 / 130);
  });

  it('does not match reversed or non-consecutive controls', () => {
    const reversed = run(
      [45, 31],
      [
        [45, 10],
        [31, 20],
      ],
    );
    const detour = run(
      [31, 40, 45],
      [
        [31, 10],
        [40, 20],
        [45, 30],
      ],
    );
    expect(compare(h21, reversed, detour).legs).toEqual([]);
  });

  it('treats a crossing point as part of the leg', () => {
    const crossing = run(
      [31, 'X1', 45],
      [
        [31, 10],
        [45, 20],
      ],
    );
    expect(compare(h21, crossing).legs).toEqual([]);
  });

  it('requires the same physical start and finish', () => {
    const same = run(['S1', 31, 'F1'], [[31, 90]]);
    const elsewhere = run(['S2', 31, 'F2'], [[31, 90]]);
    const named = run(['S1', 31, 'F1'], [[31, 90]], { startName: 'Start 2' });
    expect(names(compare(run(['S1', 31, 'F1'], [[31, 100]]), same))).toEqual(['S1>31', '31>F1']);
    expect(compare(run(['S1', 31, 'F1'], [[31, 100]]), elsewhere).legs).toEqual([]);
    expect(names(compare(run(['S1', 31, 'F1'], [[31, 100]]), named))).toEqual(['31>F1']);
  });

  it('excludes repeated legs between different courses and keeps them on identical ones', () => {
    const butterfly: Points = [31, 45, 50, 31, 45];
    const times: Array<[number, number]> = [
      [31, 10],
      [45, 20],
      [50, 30],
      [31, 45],
      [45, 60],
    ];
    const same = compare(run(butterfly, times), run(butterfly, times));
    expect(same.legs.map((leg) => leg.cells[1]!.duration)).toEqual([10, 10, 15, 15]);
    const other = compare(
      run(butterfly, times),
      run(
        [31, 45],
        [
          [31, 5],
          [45, 9],
        ],
      ),
    );
    expect(other.legs).toEqual([]);
    expect(other.coverage.ambiguousLegs).toBe(2);
  });

  it('uses only legs on which the fitting fork variants agree', () => {
    const forked = resolveRun({
      status: 'Active',
      time: null,
      splits: splits([
        [31, 10],
        [45, 20],
      ]),
      courses: [course([31, 45, 60, 70]), course([31, 45, 61, 70])],
      controlsCount: null,
      startName: null,
    });
    expect(forked.run?.legs.map((leg) => `${leg.from}>${leg.to}`)).toEqual(['31>45']);
    // Coverage still counts the whole course.
    expect(compare(forked, forked).coverage.referenceLegs).toBe(3);
  });

  it('does not let a shorter variant win over one the radio data also fit', () => {
    // Splits 31 and 45 cover 31>45 completely, but also a part of 31>60>45.
    const radio = resolveRun({
      status: 'OK',
      time: 100,
      splits: splits([
        [31, 10],
        [45, 40],
      ]),
      courses: [course(['S1', 31, 45, 'F1']), course(['S1', 31, 60, 45, 'F1'])],
      controlsCount: null,
      startName: null,
    });
    // Only the legs both variants have remain.
    expect(radio.run?.legs.map((leg) => `${leg.from}>${leg.to}`)).toEqual(['S1>31', '45>F1']);
  });

  it('assigns partial radio data only to unambiguous, neighbouring controls', () => {
    const radio = run(
      [31, 45, 52, 63],
      [
        [31, 100],
        [52, 300],
        [63, 400],
      ],
    );
    expect(radio.run?.legs.map((leg) => leg.duration)).toEqual([null, null, 100]);
    const loop = run([31, 45, 31, 45], [[31, 10]]);
    expect(loop.run?.legs.every((leg) => leg.duration === null)).toBe(true);
  });

  it('ignores additional punches and leaves missing punches without time', () => {
    const extra = run(
      [31, 45],
      [
        [31, 10],
        [99, 15],
        [45, 30],
      ],
    );
    expect(extra.run?.legs[0]?.duration).toBe(20);
    const missing = run(
      [31, 45, 52],
      [
        [31, 10],
        [45, null],
        [52, 40],
      ],
      { status: 'MissingPunch' },
    );
    expect(missing.run?.legs.map((leg) => leg.duration)).toEqual([null, null]);
  });

  it('reports why a competitor cannot be compared', () => {
    expect(run([31], []).issue).toBe('NO_SPLITS');
    expect(
      run(
        [31, 45],
        [
          [45, 1],
          [31, 2],
        ],
      ).issue,
    ).toBe('COURSE_MISMATCH');
    expect(run(null, [[31, 10]]).issue).toBe('NO_COURSE_DATA');
    expect(
      resolveRun({
        status: 'OK',
        time: 20,
        splits: splits([[31, 10]]),
        courses: [[{ code: '31', type: 'CONTROL', randomOrder: true }]],
        controlsCount: null,
        startName: null,
      }).issue,
    ).toBe('UNSUPPORTED_COURSE');
  });

  it('accepts a recorded sequence only when it is complete, without start and finish', () => {
    const entries: Array<[number, number]> = [
      [31, 10],
      [45, 30],
    ];
    const complete = run(null, entries, { controlsCount: 2 });
    expect(complete.run).toMatchObject({ source: 'RECORDED_SEQUENCE' });
    expect(complete.run?.legs.map((leg) => `${leg.from}>${leg.to}`)).toEqual(['31>45']);
    expect(run(null, entries, { controlsCount: 3 }).issue).toBe('NO_COURSE_DATA');
    expect(run(null, entries, { controlsCount: 2, status: 'Active' }).issue).toBe('NO_COURSE_DATA');
  });

  it('ignores a course without controls and uses the recorded sequence', () => {
    const entries: Array<[number, number]> = [
      [31, 10],
      [45, 30],
    ];
    const empty = run(['S1', 'F1'], entries, { controlsCount: 2 });
    expect(empty.run).toMatchObject({ source: 'RECORDED_SEQUENCE' });
  });

  it('resolves alternative control codes', () => {
    const replaced = run(
      [31, 45],
      [
        [131, 10],
        [45, 30],
      ],
      { aliases: new Map([[131, 31]]) },
    );
    expect(replaced.run?.legs[0]?.duration).toBe(20);
  });

  it('keeps group totals on the intersection and pair totals on each pair', () => {
    const path: Points = [31, 45, 52, 63];
    const reference = run(path, [
      [31, 0],
      [45, 130],
      [52, 200],
      [63, 392],
    ]);
    const tied = run(path, [
      [31, 0],
      [45, 130],
      [52, 190],
      [63, 390],
    ]);
    const missing = run(path, [
      [31, 0],
      [45, 120],
      [52, 180],
      [63, null],
    ]);
    const result = compare(reference, tied, missing);
    expect(result.group?.legCount).toBe(2);
    expect(result.group?.totals.map((total) => total.totalSeconds)).toEqual([200, 190, 180]);
    expect(result.group?.totals.map((total) => total.fastestLegs)).toEqual([0, 1, 2]);
    expect(result.pairwise[0]).toMatchObject({
      legCount: 3,
      referenceSeconds: 392,
      competitorSeconds: 390,
      won: 1,
      lost: 1,
      tied: 1,
    });
    expect(result.pairwise[1]).toMatchObject({ legCount: 2, diffSeconds: -20 });
    expect(result.legs[2]!.sharedByAll).toBe(false);
    expect(result.legs[2]!.cells[2]).toMatchObject({
      duration: null,
      reason: 'NO_TIME',
      rank: null,
    });
    expect(result.legs[1]!.cells.map((cell) => cell.cumulativeDiff)).toEqual([0, -10, -20]);
  });

  it('ties share the rank and a single time has none', () => {
    const tied = compare(h21, h21);
    expect(tied.legs.flatMap((leg) => leg.cells.map((cell) => cell.rank))).toEqual(
      new Array(tied.legs.length * 2).fill(1),
    );
    const alone = compare(
      run(
        [31, 45],
        [
          [31, 10],
          [45, 20],
        ],
      ),
      run([31, 45], [[31, 10]], { status: 'Active' }),
    );
    expect(alone.legs[0]!.cells[0]!.rank).toBeNull();
    expect(alone.group).toBeNull();
  });

  it('lists course leg keys without timing data', () => {
    expect([...courseLegKeys([course(['S1', 31, 45])], null)!.totals.keys()]).toEqual([
      'S:S1>C:31',
      'C:31>C:45',
    ]);
    expect(courseLegKeys([], null)).toBeNull();
  });
});
