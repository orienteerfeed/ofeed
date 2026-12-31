import { raceReportSchema } from '@repo/shared';
import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';

import type { AppPrismaClient } from '../../../db/prisma-client.js';
import type { GraphQLAuthContext } from '../../../graphql/context.types.js';
import { schema } from '../../../graphql/schema.js';
import { findMyRaceCompetitorId, findRaceReport } from '../race-report.service.js';

// Same graphql instance as the schema (dual-package hazard under Vitest).
const require = createRequire(import.meta.url);
const pothosRequire = createRequire(require.resolve('@pothos/core'));
const { graphql } = pothosRequire('graphql') as typeof import('graphql');

const anonymous = { isAuthenticated: false, type: null } as const satisfies GraphQLAuthContext;
const user = {
  isAuthenticated: true,
  type: 'jwt',
  userId: 7,
} as const satisfies GraphQLAuthContext;

type Options = {
  published?: boolean;
  splitMode?: 'UNRESTRICTED' | 'SCHEDULED' | 'DISABLED';
  resultListMode?: 'Unordered' | 'UnorderedNoTimes' | null;
  discipline?: string;
  eventFormat?: string;
  withSplits?: boolean;
  classSize?: number;
};

const runners = [
  [60, 120, 240],
  [66, 132, 264],
  [62, 180, 302],
  [70, 140, 280],
];

function fixture(options: Options = {}) {
  const rows = Array.from({ length: options.classSize ?? runners.length }, (_, index) => ({
    id: index + 1,
    firstname: `First${index + 1}`,
    lastname: `Last${index + 1}`,
    status: 'OK',
    time: runners[index]?.[2] ?? 400,
    organisation: { name: 'Club' },
  }));
  const splits = runners.flatMap(([first, second], index) => [
    { competitorId: index + 1, controlCode: 31, time: first! },
    { competitorId: index + 1, controlCode: 32, time: second! },
  ]);
  const prisma = {
    event: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'race',
        published: options.published ?? true,
        splitPublicationMode: options.splitMode ?? 'UNRESTRICTED',
        splitPublicationAt: new Date('2999-01-01T00:00:00Z'),
        startListRevisions: [],
        _count: { startListRevisions: 0 },
        date: new Date('2026-09-01'),
        externalSource: 'ORIS',
        // loadEventAccess: an unrelated signed-in user
        organizerOrganizationId: null,
        organizerOrganization: null,
        members: [],
      }),
    },
    competitor: {
      findFirst: vi.fn(async ({ where }: { where: { id: number; class: { eventId: string } } }) =>
        where.class.eventId === 'race' && where.id <= rows.length
          ? {
              classId: 42,
              class: {
                id: 42,
                name: 'H21',
                resultListMode: options.resultListMode ?? null,
                event: {
                  name: 'Race',
                  discipline: options.discipline ?? 'MIDDLE',
                  eventFormat: options.eventFormat ?? 'Standard',
                  splitPublicationAt: new Date('2999-01-01T00:00:00Z'),
                },
              },
            }
          : null,
      ),
      findMany: vi.fn().mockResolvedValue(rows),
    },
    split: { findMany: vi.fn().mockResolvedValue(options.withSplits === false ? [] : splits) },
    userIdentity: { findUnique: vi.fn().mockResolvedValue({ providerUserId: '5186' }) },
    registration: { findMany: vi.fn().mockResolvedValue([{ registration: 'ABC1201' }]) },
    user: { findUnique: vi.fn().mockResolvedValue({ role: 'USER' }) },
  };
  return { prisma, db: prisma as unknown as AppPrismaClient };
}

const request = { eventId: 'race', competitorId: 3 };

describe('race report access', () => {
  it('serves an anonymous visitor a full report that matches the shared contract', async () => {
    const { db } = fixture();
    const report = await findRaceReport(db, anonymous, request);
    expect(() => raceReportSchema.parse(report)).not.toThrow();
    expect(report).toMatchObject({
      unavailableReason: null,
      result: { timeSeconds: 302, position: 4, rankedCount: 4 },
    });
    expect(report!.legs).toHaveLength(3);
  });

  it('serves a signed-in stranger the same data as an anonymous visitor', async () => {
    const { db } = fixture();
    await expect(findRaceReport(db, user, request)).resolves.toEqual(
      await findRaceReport(db, anonymous, request),
    );
  });

  it('returns nothing for unpublished events or competitors outside the event', async () => {
    const hidden = fixture({ published: false });
    await expect(findRaceReport(hidden.db, anonymous, request)).resolves.toBeNull();
    await expect(findRaceReport(hidden.db, user, request)).resolves.toBeNull();
    expect(hidden.prisma.competitor.findMany).not.toHaveBeenCalled();

    const { prisma, db } = fixture();
    await expect(
      findRaceReport(db, anonymous, { eventId: 'race', competitorId: 99 }),
    ).resolves.toBeNull();
    expect(prisma.competitor.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 99, class: { eventId: 'race' } } }),
    );
    expect(prisma.split.findMany).not.toHaveBeenCalled();
  });

  it.each([
    [{ splitMode: 'DISABLED' }, 'SPLITS_DISABLED'],
    [{ splitMode: 'SCHEDULED' }, 'SPLITS_WAITING_FOR_SCHEDULED'],
    [{ resultListMode: 'Unordered' }, 'UNORDERED_RESULTS'],
    [{ resultListMode: 'UnorderedNoTimes' }, 'HIDDEN_BY_RESULT_MODE'],
    [{ discipline: 'RELAY' }, 'UNSUPPORTED_RELAY'],
    [{ eventFormat: 'ScoreO' }, 'UNSUPPORTED_SCORE_O'],
    [{ classSize: 1501 }, 'CLASS_TOO_LARGE'],
  ] as const)('never loads splits when unavailable: %o', async (options, reason) => {
    const { prisma, db } = fixture(options);
    const report = await findRaceReport(db, anonymous, request);
    expect(report).toMatchObject({ unavailableReason: reason, legs: [], insights: [] });
    expect(report!.summary.totalEstimatedLoss).toBeNull();
    expect(prisma.split.findMany).not.toHaveBeenCalled();
  });

  it('suppresses rankings and times according to the result mode', async () => {
    const unordered = await findRaceReport(
      fixture({ resultListMode: 'Unordered' }).db,
      anonymous,
      request,
    );
    expect(unordered!.result).toEqual({ timeSeconds: 302, position: null, rankedCount: null });
    const noTimes = await findRaceReport(
      fixture({ resultListMode: 'UnorderedNoTimes' }).db,
      anonymous,
      request,
    );
    expect(noTimes!.result).toEqual({ timeSeconds: null, position: null, rankedCount: null });
  });

  it('reflects a publication change on the very next request', async () => {
    const { prisma, db } = fixture();
    expect((await findRaceReport(db, anonymous, request))!.legs).toHaveLength(3);
    const event = await prisma.event.findUnique();
    prisma.event.findUnique.mockResolvedValue({ ...event, splitPublicationMode: 'DISABLED' });
    expect((await findRaceReport(db, anonymous, request))!.legs).toEqual([]);
  });

  it('reports a competitor without splits as unavailable', async () => {
    const report = await findRaceReport(fixture({ withSplits: false }).db, anonymous, request);
    expect(report).toMatchObject({ unavailableReason: 'NO_SPLITS', legs: [] });
  });

  it('answers over GraphQL anonymously without leaking errors for hidden events', async () => {
    const run = (db: AppPrismaClient) =>
      graphql({
        schema,
        source: `{ raceReport(eventId: "race", competitorId: 3) {
          competitor { lastname } summary { totalEstimatedLoss } legs { index position }
          methodology { limitations }
        } myRaceCompetitorId(eventId: "race") }`,
        contextValue: { prisma: db, auth: anonymous },
      });
    const visible = await run(fixture().db);
    expect(visible.errors).toBeUndefined();
    expect(visible.data).toMatchObject({ myRaceCompetitorId: null });
    const hidden = await run(fixture({ published: false }).db);
    expect(hidden.errors).toBeUndefined();
    expect(hidden.data).toEqual({ raceReport: null, myRaceCompetitorId: null });
  });
});

describe('my race', () => {
  it('returns the single matching entry of the event for the event year', async () => {
    const { prisma, db } = fixture();
    prisma.competitor.findMany.mockResolvedValue([{ id: 3 }]);
    await expect(findMyRaceCompetitorId(db, user, 'race')).resolves.toBe(3);
    expect(prisma.registration.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { source: 'ORIS', externalId: '5186', sport: 'OB', year: 2026 },
      }),
    );
    expect(prisma.competitor.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { class: { eventId: 'race' }, registration: 'ABC1201' },
      }),
    );
  });

  it('selects nobody when unlinked, ambiguous, anonymous or unpublished', async () => {
    const { prisma, db } = fixture();
    prisma.competitor.findMany.mockResolvedValueOnce([{ id: 3 }, { id: 4 }]);
    await expect(findMyRaceCompetitorId(db, user, 'race')).resolves.toBeNull();
    prisma.registration.findMany.mockResolvedValueOnce([
      { registration: 'ABC1201' },
      { registration: 'DEF1201' },
    ]);
    await expect(findMyRaceCompetitorId(db, user, 'race')).resolves.toBeNull();
    prisma.userIdentity.findUnique.mockResolvedValueOnce(null);
    await expect(findMyRaceCompetitorId(db, user, 'race')).resolves.toBeNull();
    await expect(findMyRaceCompetitorId(db, anonymous, 'race')).resolves.toBeNull();
    await expect(
      findMyRaceCompetitorId(fixture({ published: false }).db, user, 'race'),
    ).resolves.toBeNull();
  });
});
