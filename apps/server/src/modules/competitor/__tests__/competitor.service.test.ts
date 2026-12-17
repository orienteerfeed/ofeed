import { describe, expect, it, vi } from 'vitest';

import {
  findCompetitorRadioSplits,
  findCompetitorsByCard,
  findCompetitorsByOrganisation,
  findCompetitorsByRegistration,
  findOrganisationNamesByEvent,
  findResultFeedByEvent,
  searchOrganisationNamesByEvent,
} from '../competitor.service.js';

describe('findResultFeedByEvent', () => {
  it('returns a complete snapshot even above 2500 results, preserving the GraphQL selection', async () => {
    const results = Array.from({ length: 2501 }, (_, id) => ({ id, status: 'OK' }));
    const prisma = {
      competitor: {
        findMany: vi.fn(async (args: { take?: number }) =>
          results.slice(0, args.take ?? results.length),
        ),
      },
    };
    const query = { include: { class: true } };

    const feed = await findResultFeedByEvent(prisma as never, 'event-1', query);

    expect(feed).toHaveLength(2501);
    expect(feed).toContainEqual(results[2500]);
    expect(prisma.competitor.findMany).toHaveBeenCalledWith({
      ...query,
      where: {
        class: { is: { eventId: 'event-1' } },
        status: { in: expect.arrayContaining(['OK', 'Finished', 'Disqualified']) },
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    });
  });
});

describe('findOrganisationNamesByEvent', () => {
  it('returns organisation country fields normalized to alpha-2 codes', async () => {
    const prisma = {
      competitor: {
        groupBy: vi.fn().mockResolvedValue([
          {
            organisationId: 2481,
            _count: { organisationId: 3 },
          },
        ]),
      },
      organisation: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 2481,
            name: 'Klub OB Sokol Pezinok',
            nationality: 'SVK',
          },
        ]),
      },
      country: {
        findMany: vi.fn().mockResolvedValue([
          {
            countryCode: 'SK',
            countryName: 'Slovakia',
          },
        ]),
      },
    };

    await expect(
      findOrganisationNamesByEvent(prisma as never, { eventId: 'event-1' }),
    ).resolves.toEqual([
      {
        id: 2481,
        name: 'Klub OB Sokol Pezinok',
        countryCode: 'SK',
        country: 'Slovakia',
        competitors: 3,
      },
    ]);

    expect(prisma.country.findMany).toHaveBeenCalledWith({
      where: { countryCode: { in: ['SK'] } },
      select: { countryCode: true, countryName: true },
    });
  });
});

describe('findCompetitorsByCard', () => {
  it('filters competitors by SI card number within the requested event', async () => {
    const prisma = {
      competitor: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    const query = {
      include: {
        class: true,
      },
    };

    await findCompetitorsByCard(prisma as never, { eventId: 'event-1', card: 8123456 }, query);

    expect(prisma.competitor.findMany).toHaveBeenCalledWith({
      ...query,
      where: {
        card: 8123456,
        class: { is: { eventId: 'event-1' } },
      },
      orderBy: [{ lastname: 'asc' }, { firstname: 'asc' }, { id: 'asc' }],
    });
  });
});

describe('findCompetitorsByRegistration', () => {
  it('filters competitors by registration within the requested event', async () => {
    const prisma = {
      competitor: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    const query = {
      include: {
        class: true,
      },
    };

    await findCompetitorsByRegistration(
      prisma as never,
      { eventId: 'event-1', registration: 'ABC9955' },
      query,
    );

    expect(prisma.competitor.findMany).toHaveBeenCalledWith({
      ...query,
      where: {
        registration: 'ABC9955',
        class: { is: { eventId: 'event-1' } },
      },
      orderBy: [{ lastname: 'asc' }, { firstname: 'asc' }, { id: 'asc' }],
    });
  });
});

describe('findCompetitorRadioSplits', () => {
  const classWithCourse = (classId: number, controls: Array<{ code: string; radio: boolean }>) => ({
    id: classId,
    eventId: 'event-1',
    course: {
      courseControls: controls.map((control, index) => ({
        sequence: index + 2,
        legLength: null,
        control: { ...control, latitude: null, longitude: null },
      })),
    },
  });

  it('loads only splits at numeric radio control codes of the class', async () => {
    const prisma = {
      class: {
        findUnique: vi.fn().mockResolvedValue(
          classWithCourse(9001, [
            { code: '31', radio: false },
            { code: '100', radio: true },
            { code: 'F1', radio: true },
            { code: '101', radio: true },
            { code: '100', radio: true },
          ]),
        ),
      },
      split: { findMany: vi.fn().mockResolvedValue([{ id: 1, controlCode: 100, time: 600 }]) },
    };

    const splits = await findCompetitorRadioSplits(prisma as never, { id: 7, classId: 9001 });

    expect(splits).toEqual([{ id: 1, controlCode: 100, time: 600 }]);
    expect(prisma.split.findMany).toHaveBeenCalledWith({
      where: { competitorId: 7, controlCode: { in: [100, 101] } },
      orderBy: { time: 'asc' },
    });
  });

  it('skips the split query when the class has no radio controls', async () => {
    const prisma = {
      class: {
        findUnique: vi
          .fn()
          .mockResolvedValue(classWithCourse(9002, [{ code: '31', radio: false }])),
      },
      split: { findMany: vi.fn() },
    };

    expect(await findCompetitorRadioSplits(prisma as never, { id: 8, classId: 9002 })).toEqual([]);
    expect(prisma.split.findMany).not.toHaveBeenCalled();
  });
});

describe('searchOrganisationNamesByEvent', () => {
  it('matches regardless of case and diacritics (name column is utf8mb4_bin)', async () => {
    const prisma = {
      organisation: {
        findMany: vi.fn(async () => [
          { name: 'Zlín' },
          { name: 'Kotlářka' },
          { name: 'Kotlarka' },
          { name: 'ŠK HADVEO Banská Bystrica' },
        ]),
      },
    };

    const kotl = await searchOrganisationNamesByEvent(prisma as never, {
      eventId: 'e',
      q: 'KOTLAR',
    });
    expect(kotl.map((row) => row.name)).toEqual(['Kotlarka', 'Kotlářka']);

    const hadveo = await searchOrganisationNamesByEvent(prisma as never, {
      eventId: 'e',
      q: 'sk had',
    });
    expect(hadveo).toEqual([{ name: 'ŠK HADVEO Banská Bystrica', competitors: 0 }]);
  });
});

describe('findCompetitorsByOrganisation', () => {
  it('uses a folded exact event-scoped name and keeps legacy short-name matching', async () => {
    const prisma = {
      organisation: {
        findMany: vi.fn().mockResolvedValue([
          { id: 1, name: 'Kotlářka' },
          { id: 2, name: 'KOTLARKA' },
          { id: 3, name: 'Kotlářka Praha' },
        ]),
      },
      competitor: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const query = { include: { class: true } };
    await findCompetitorsByOrganisation(
      prisma as never,
      { eventId: 'event-1', organisation: 'kotlarka' },
      query,
    );
    expect(prisma.organisation.findMany).toHaveBeenCalledWith({
      where: { eventId: 'event-1' },
      select: { id: true, name: true },
    });
    expect(prisma.competitor.findMany).toHaveBeenCalledWith({
      ...query,
      where: {
        class: { is: { eventId: 'event-1' } },
        OR: [
          { organisationId: { in: [1, 2] } },
          { organisation: { is: { eventId: 'event-1', shortName: { equals: 'kotlarka' } } } },
        ],
      },
      orderBy: [{ lastname: 'asc' }, { firstname: 'asc' }],
    });
  });

  it('does not broaden an exact organisation ID filter', async () => {
    const prisma = {
      organisation: { findMany: vi.fn() },
      competitor: { findMany: vi.fn().mockResolvedValue([]) },
    };
    await findCompetitorsByOrganisation(prisma as never, {
      eventId: 'event-1',
      organisationId: 2,
      organisation: 'kotlarka',
    });
    expect(prisma.organisation.findMany).not.toHaveBeenCalled();
    expect(prisma.competitor.findMany).toHaveBeenCalledWith({
      where: { class: { is: { eventId: 'event-1' } }, organisationId: 2 },
      orderBy: [{ lastname: 'asc' }, { firstname: 'asc' }],
    });
  });
});
