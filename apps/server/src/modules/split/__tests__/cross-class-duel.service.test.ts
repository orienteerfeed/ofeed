import { describe, expect, it, vi } from 'vitest';

import type { AppPrismaClient } from '../../../db/prisma-client.js';
import type { GraphQLAuthContext } from '../../../graphql/context.types.js';
import {
  findMyCrossClassCompetitorIds,
  loadCrossClassCandidates,
  loadCrossClassDuel,
} from '../cross-class-duel.service.js';

const guest = { isAuthenticated: false, type: null } as const;
const auth = {
  isAuthenticated: true,
  type: 'jwt',
  userId: 7,
} as const satisfies GraphQLAuthContext;
const options = { allowStaffAccess: false };
const input = { eventId: 'race', referenceCompetitorId: 1, competitorIds: [2, 3, 99, 2] };

const course = (codes: string[]) => ({
  courseControls: codes.map((controlCode) => ({
    controlCode,
    type: 'CONTROL',
    randomOrder: false,
    control: null,
  })),
});
const category = (id: number, name: string, codes: string[], resultListMode: string | null) => ({
  id,
  name,
  resultListMode,
  courseImportExternalId: null,
  controlsCount: null,
  startName: null,
  course: course(codes),
  courseVariants: [],
});
const classes = [
  category(10, 'H21', ['31', '45'], null),
  category(20, 'H35', ['40', '31', '45'], null),
  // Unordered lists must not be rebuilt from splits.
  category(30, 'Open', ['31', '45'], 'Unordered'),
];
const people = [
  { id: 1, classId: 10, codes: [31, 45] },
  { id: 2, classId: 20, codes: [40, 31, 45] },
  { id: 3, classId: 30, codes: [31, 45] },
].map((row) => ({
  ...row,
  firstname: 'Jan',
  lastname: `Runner ${row.id}`,
  status: 'OK',
  time: 500,
  organisation: null,
  splits: row.codes.map((controlCode, index) => ({ controlCode, time: (index + 1) * 60 })),
}));

function fixture(event: Record<string, unknown> = {}) {
  const prisma = {
    event: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'race',
        published: true,
        splitPublicationMode: 'UNRESTRICTED',
        splitPublicationAt: null,
        startListRevisions: [],
        _count: { startListRevisions: 0 },
        ...event,
      }),
      findFirst: vi.fn().mockResolvedValue({ date: new Date('2026-09-01') }),
    },
    class: { findMany: vi.fn().mockResolvedValue(classes) },
    course: { findMany: vi.fn().mockResolvedValue([]) },
    control: { findMany: vi.fn().mockResolvedValue([]) },
    competitor: {
      findMany: vi.fn(({ where }: { where: { id?: { in: number[] }; registration?: string } }) =>
        Promise.resolve(
          where.registration
            ? people.slice(0, 1).map((row) => ({ id: row.id, class: classes[0] }))
            : people.filter((row) => !where.id || where.id.in.includes(row.id)),
        ),
      ),
    },
    userIdentity: { findUnique: vi.fn().mockResolvedValue({ providerUserId: '5186' }) },
    registration: { findMany: vi.fn().mockResolvedValue([{ registration: 'ABC1201' }]) },
  };
  return { prisma, db: prisma as unknown as AppPrismaClient };
}

describe('cross-class duel service', () => {
  it('compares published classes and hides restricted and foreign competitors', async () => {
    const { prisma, db } = fixture();
    const result = await loadCrossClassDuel(db, guest, input, options);
    expect(result.competitors.map((row) => row.id)).toEqual([1, 2]);
    expect(result.excluded).toEqual([
      { competitorId: 3, reason: 'NOT_PUBLISHED' },
      { competitorId: 99, reason: 'UNAVAILABLE' },
    ]);
    expect(result.legs).toHaveLength(1);
    // Membership is always scoped to the event, and splits only to allowed IDs.
    expect(prisma.competitor.findMany.mock.calls.map(([args]) => args.where)).toEqual([
      { id: { in: [1, 2, 3, 99] }, class: { eventId: 'race' } },
      { id: { in: [1, 2] }, class: { eventId: 'race' } },
    ]);
  });

  it('rejects a restricted reference before reading splits', async () => {
    const { prisma, db } = fixture();
    await expect(
      loadCrossClassDuel(db, guest, { ...input, referenceCompetitorId: 3 }, options),
    ).rejects.toThrow('Reference competitor is not available');
    expect(prisma.competitor.findMany).toHaveBeenCalledTimes(1);
  });

  it.each([
    { splitPublicationMode: 'DISABLED' },
    { splitPublicationMode: 'SCHEDULED', splitPublicationAt: new Date('2999-01-01') },
    { published: false },
  ])('exposes nothing when the event is restricted: %o', async (event) => {
    const { prisma, db } = fixture(event);
    await expect(loadCrossClassDuel(db, guest, input, options)).rejects.toThrow();
    const selects = prisma.competitor.findMany.mock.calls;
    expect(selects.length).toBeLessThanOrEqual(1);
  });

  it('enforces the selection limit', async () => {
    const { db } = fixture();
    for (const competitorIds of [[], [2, 3, 4, 5, 6, 7, 8, 9]]) {
      await expect(
        loadCrossClassDuel(db, guest, { ...input, competitorIds }, options),
      ).rejects.toThrow('Invalid cross-class duel selection');
    }
  });

  it('lists only competitors of accessible classes with potential shared legs', async () => {
    const { prisma, db } = fixture();
    prisma.competitor.findMany.mockResolvedValueOnce(people.slice(0, 2));
    const result = await loadCrossClassCandidates(
      db,
      guest,
      { eventId: 'race', referenceCompetitorId: 1 },
      options,
    );
    expect(result.classes).toEqual([
      { id: 10, name: 'H21', accessible: true, sharedLegs: 1 },
      { id: 20, name: 'H35', accessible: true, sharedLegs: 1 },
      { id: 30, name: 'Open', accessible: false, sharedLegs: null },
    ]);
    expect(prisma.competitor.findMany.mock.calls[0]![0].where).toMatchObject({
      classId: { in: [10, 20] },
    });
  });

  it('counts repeated legs between classes running an identical course', async () => {
    const { prisma, db } = fixture();
    const loop = ['31', '45', '50', '31', '45'];
    prisma.class.findMany.mockResolvedValueOnce([
      category(10, 'H35', loop, null),
      category(20, 'D21', loop, null),
    ]);
    prisma.competitor.findMany.mockResolvedValueOnce(people.slice(0, 2));
    const result = await loadCrossClassCandidates(
      db,
      guest,
      { eventId: 'race', referenceCompetitorId: 1 },
      options,
    );
    expect(result.classes.map((row) => row.sharedLegs)).toEqual([3, 3]);
  });

  it('finds the own entry by linked ORIS registration only', async () => {
    const { prisma, db } = fixture();
    const mine = () => findMyCrossClassCompetitorIds(db, auth, { eventId: 'race' }, options);
    await expect(mine()).resolves.toEqual([1]);
    expect(prisma.competitor.findMany.mock.calls[0]![0].where).toMatchObject({
      splits: { some: { time: { not: null } } },
    });
    prisma.registration.findMany.mockResolvedValueOnce([
      { registration: 'ABC1201' },
      { registration: 'DEF1201' },
    ]);
    await expect(mine()).resolves.toEqual([]);
    await expect(
      findMyCrossClassCompetitorIds(db, guest, { eventId: 'race' }, options),
    ).rejects.toThrow();
  });
});
