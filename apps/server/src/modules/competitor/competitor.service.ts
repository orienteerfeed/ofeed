import { RESULT_DATA_STATUSES } from '@repo/shared';

import type { AppPrismaClient } from '../../db/prisma-client.js';
import { ConflictError } from '../../exceptions/index.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { GraphQLAuthContext } from '../../graphql/context.types.js';
import {
  COMPETITORS_BY_CLASS_UPDATED,
  COMPETITOR_UPDATED,
  pubsub as defaultPubsub,
  subscribeWithInitial,
} from '../../lib/pubsub.js';
import { requireEventOwnerOrAdmin } from '../../utils/authz.js';
import { normalizeCountryAlpha2 } from '../../utils/country-code.js';
import { decorateCompetitorsWithCurrentCzechRankingState } from '../../utils/czech-ranking.js';
import {
  changeCompetitorStatus as changeEventCompetitorStatus,
  storeCompetitor,
  updateCompetitor,
} from '../event/event.service.js';
import {
  assertSplitPublicationAccessible,
  assertSplitPublicationAccessibleForCompetitor,
} from '../event/split-publication.service.js';
import { getRadioControlCodesByClassId } from '../course/course.service.js';
import { flattenOrganisation, organisationSelect } from '../event/organisation.helpers.js';
import type {
  CompetitorsByOrganisationInput,
  CompetitorsByCardInput,
  CompetitorsByRegistrationInput,
  OrganisationNamesInput,
  OrganisationsInput,
  SearchOrganisationNamesInput,
  StatusChangeInput,
  StoreCompetitorInput,
  UpdateCompetitorInput,
} from './competitor.schema.js';

export type CompetitorFindUniqueSelection = Omit<Prisma.CompetitorFindUniqueArgs, 'where'>;
export type CompetitorFindManySelection = Omit<Prisma.CompetitorFindManyArgs, 'where'>;
export type OrganisationFindManySelection = Omit<Prisma.OrganisationFindManyArgs, 'where'>;

export type CompetitorsByClassUpdatedPayload = {
  competitorsByClassUpdated: Awaited<ReturnType<typeof findCompetitorsByClassWithLegacyShape>>;
};

export type CompetitorUpdatedPayload = {
  competitorUpdated: unknown;
};

function isNonNull<T>(value: T): value is NonNullable<T> {
  return value !== null && value !== undefined;
}

const competitorByIdLegacyClassSelect = {
  id: true,
  externalId: true,
  name: true,
  length: true,
  climb: true,
  controlsCount: true,
} as const;

export function findCompetitorById(
  prisma: AppPrismaClient,
  id: number,
  query: CompetitorFindUniqueSelection = {},
) {
  return prisma.competitor.findUnique({
    ...query,
    where: { id },
  });
}

export async function findCompetitorByIdWithLegacyShape(prisma: AppPrismaClient, id: number) {
  const competitor = await findCompetitorById(prisma, id, {
    include: {
      class: { select: competitorByIdLegacyClassSelect },
      organisation: { select: organisationSelect },
    },
  });

  return flattenOrganisation(competitor);
}

export async function findCompetitorsByClass(
  prisma: AppPrismaClient,
  classId: number,
  query: CompetitorFindManySelection = {},
) {
  try {
    const competitors = await prisma.competitor.findMany({
      ...query,
      where: { classId },
    });

    return decorateCompetitorsWithCurrentCzechRankingState(classId, competitors);
  } catch (error) {
    console.error('Error fetching competitors by class:', error);
    throw new Error('Failed to fetch competitors');
  }
}

export async function findCompetitorsByClassWithLegacyShape(
  prisma: AppPrismaClient,
  classId: number,
  includeSplits = false,
) {
  const competitors = await findCompetitorsByClass(prisma, classId, {
    include: {
      organisation: { select: organisationSelect },
      ...(includeSplits
        ? {
            splits: {
              select: {
                controlCode: true,
                time: true,
              },
              orderBy: { id: 'asc' },
            },
          }
        : {}),
    },
  });

  return competitors.map((competitor) => flattenOrganisation(competitor)).filter(isNonNull);
}

export function findCompetitorsByTeam(
  prisma: AppPrismaClient,
  teamId: number,
  query: CompetitorFindManySelection = {},
) {
  return prisma.competitor.findMany({
    ...query,
    where: { teamId },
  });
}

export async function findCompetitorsByTeamWithLegacyShape(
  prisma: AppPrismaClient,
  teamId: number,
) {
  const competitors = await findCompetitorsByTeam(prisma, teamId, {
    include: { organisation: { select: organisationSelect } },
  });

  return competitors.map((competitor) => flattenOrganisation(competitor)).filter(isNonNull);
}

export async function findCompetitorsByOrganisation(
  prisma: AppPrismaClient,
  input: CompetitorsByOrganisationInput,
  query: CompetitorFindManySelection = {},
) {
  if (typeof input.organisationId !== 'number' && !input.organisation) {
    return prisma.competitor.findMany({
      ...query,
      where: {
        id: { in: [] },
      },
    });
  }

  const organisation = input.organisation;
  const where: Prisma.CompetitorWhereInput = {
    class: { is: { eventId: input.eventId } },
  };

  if (typeof input.organisationId === 'number') {
    where.organisationId = input.organisationId;
  } else if (organisation) {
    // Keep legacy name lookup insensitive to case and accents without using
    // folded names for writes or changing the exact organisationId filter.
    const clubs = await prisma.organisation.findMany({
      where: { eventId: input.eventId },
      select: { id: true, name: true },
    });
    const name = foldForSearch(organisation);
    where.OR = [
      {
        organisationId: {
          in: clubs.filter((club) => foldForSearch(club.name) === name).map((club) => club.id),
        },
      },
      { organisation: { is: { eventId: input.eventId, shortName: { equals: organisation } } } },
    ];
  }

  return prisma.competitor.findMany({
    ...query,
    where,
    orderBy: [{ lastname: 'asc' }, { firstname: 'asc' }],
  });
}

/**
 * Live result feed for a whole event: every competitor that already carries result
 * data, newest readout first.
 *
 * Ordered by `updatedAt` — the moment the result landed in OFeed — because
 * `finishTime` is frequently absent (IOF result files may omit `<FinishTime>`,
 * manual adjudications never set it). Both import paths skip the write when
 * nothing changed (`upload.competitor.ts`, `meos.service.ts`), so `updatedAt`
 * only moves on a real data change and the order stays stable across re-imports.
 *
 * Return the complete event snapshot: the client derives per-class and relay
 * ranks from it, so limiting rows would silently produce incorrect standings.
 * Any future pagination must provide authoritative ranks independently.
 */
export function findResultFeedByEvent(
  prisma: AppPrismaClient,
  eventId: string,
  query: CompetitorFindManySelection = {},
) {
  return prisma.competitor.findMany({
    ...query,
    where: {
      class: { is: { eventId } },
      status: { in: [...RESULT_DATA_STATUSES] },
    },
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
  });
}

export function findCompetitorsByCard(
  prisma: AppPrismaClient,
  input: CompetitorsByCardInput,
  query: CompetitorFindManySelection = {},
) {
  return prisma.competitor.findMany({
    ...query,
    where: {
      card: input.card,
      class: { is: { eventId: input.eventId } },
    },
    orderBy: [{ lastname: 'asc' }, { firstname: 'asc' }, { id: 'asc' }],
  });
}

export function findCompetitorsByRegistration(
  prisma: AppPrismaClient,
  input: CompetitorsByRegistrationInput,
  query: CompetitorFindManySelection = {},
) {
  return prisma.competitor.findMany({
    ...query,
    where: {
      registration: input.registration,
      class: { is: { eventId: input.eventId } },
    },
    orderBy: [{ lastname: 'asc' }, { firstname: 'asc' }, { id: 'asc' }],
  });
}

export async function findCompetitorsByOrganisationWithLegacyShape(
  prisma: AppPrismaClient,
  input: CompetitorsByOrganisationInput,
) {
  const competitors = await findCompetitorsByOrganisation(prisma, input, {
    include: {
      class: true,
      organisation: { select: organisationSelect },
    },
  });

  return competitors.map((competitor) => flattenOrganisation(competitor)).filter(isNonNull);
}

export async function findOrganisationNamesByEvent(
  prisma: AppPrismaClient,
  input: OrganisationNamesInput,
) {
  const { eventId } = input;

  const rows = await prisma.competitor.groupBy({
    by: ['organisationId'],
    where: {
      class: { is: { eventId } },
      organisationId: { not: null },
    },
    _count: { organisationId: true },
    orderBy: { _count: { organisationId: 'desc' } },
  });

  const ids = rows
    .map((row) => row.organisationId)
    .filter((id): id is number => typeof id === 'number');
  if (ids.length === 0) {
    return [];
  }

  const organisations = await prisma.organisation.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, nationality: true },
  });
  const countryCodes = [
    ...new Set(
      organisations
        .map((organisation) => normalizeCountryAlpha2(organisation.nationality))
        .filter(isNonNull),
    ),
  ];
  const countries =
    countryCodes.length > 0
      ? await prisma.country.findMany({
          where: { countryCode: { in: countryCodes } },
          select: { countryCode: true, countryName: true },
        })
      : [];
  const countryNameByCode = new Map(
    countries.map((country) => [country.countryCode, country.countryName]),
  );
  const organisationById = new Map(
    organisations.map((organisation) => {
      const countryCode = normalizeCountryAlpha2(organisation.nationality);
      return [
        organisation.id,
        {
          name: organisation.name,
          countryCode,
          country: countryCode ? (countryNameByCode.get(countryCode) ?? countryCode) : null,
        },
      ];
    }),
  );

  return rows
    .map((row) => {
      const organisation = row.organisationId ? organisationById.get(row.organisationId) : null;
      return {
        id: row.organisationId,
        name: organisation?.name ?? null,
        countryCode: organisation?.countryCode ?? null,
        country: organisation?.country ?? null,
        competitors: row._count.organisationId,
      };
    })
    .filter(
      (
        row,
      ): row is {
        id: number;
        name: string;
        countryCode: string | null;
        country: string | null;
        competitors: number;
      } => Boolean(row.name),
    );
}

const nameCollator = new Intl.Collator('cs');
const foldForSearch = (value: string) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export async function searchOrganisationNamesByEvent(
  prisma: AppPrismaClient,
  input: SearchOrganisationNamesInput,
) {
  const { eventId, q } = input;

  // Organisation.name is utf8mb4_bin (exact uniqueness), so a DB `contains`
  // would be case- and accent-sensitive. Match in JS instead.
  // ponytail: loads all organisations of the event; fine for hundreds of clubs.
  const rows = await prisma.organisation.findMany({
    where: { eventId },
    select: { name: true },
  });
  const needle = foldForSearch(q);

  return rows
    .map((row) => row.name)
    .filter((name) => foldForSearch(name).includes(needle))
    .sort(nameCollator.compare)
    .slice(0, 20)
    .map((name) => ({ name, competitors: 0 }));
}

export function findOrganisationsByEvent(
  prisma: AppPrismaClient,
  input: OrganisationsInput,
  query: OrganisationFindManySelection = {},
) {
  return prisma.organisation.findMany({
    ...query,
    where: { eventId: input.eventId },
    orderBy: { name: 'asc' },
  });
}

export async function findCompetitorSplits(
  prisma: AppPrismaClient,
  auth: GraphQLAuthContext,
  competitor: { id: number; classId?: number | null },
) {
  const splitPublicationAuth = auth as Parameters<typeof assertSplitPublicationAccessible>[1];

  if (typeof competitor.classId === 'number') {
    await assertSplitPublicationAccessible(prisma, splitPublicationAuth, competitor.classId);
  } else {
    await assertSplitPublicationAccessibleForCompetitor(
      prisma,
      splitPublicationAuth,
      competitor.id,
    );
  }

  return prisma.split.findMany({
    where: { competitorId: competitor.id },
    orderBy: { time: 'asc' },
  });
}

// ponytail: short-lived per-class cache of radio codes so one subscription push
// does not reload the course for every competitor; the splits themselves are
// still one query per competitor (as `findCompetitorSplits`), batch with a
// dataloader if large classes make that measurable.
const RADIO_CODES_CACHE_TTL_MS = 5_000;
const radioCodesCache = new Map<number, { expiresAt: number; codes: Promise<number[]> }>();

function getCachedRadioControlCodes(prisma: AppPrismaClient, classId: number): Promise<number[]> {
  const now = Date.now();
  const cached = radioCodesCache.get(classId);
  if (cached && cached.expiresAt > now) {
    return cached.codes;
  }

  // Split.controlCode is numeric; non-numeric control codes can never match a split.
  const codes = getRadioControlCodesByClassId(prisma, classId).then((radioCodes) =>
    radioCodes.map(Number).filter(Number.isInteger),
  );
  codes.catch(() => {
    // Only drop our own entry; a newer load may already have replaced it.
    if (radioCodesCache.get(classId)?.codes === codes) {
      radioCodesCache.delete(classId);
    }
  });
  for (const [cachedClassId, entry] of radioCodesCache) {
    if (entry.expiresAt <= now) radioCodesCache.delete(cachedClassId);
  }
  radioCodesCache.set(classId, { expiresAt: now + RADIO_CODES_CACHE_TTL_MS, codes });
  return codes;
}

/**
 * Splits at the radio (online) controls of the competitor's class. Public on
 * purpose: marking a control as radio is the organiser's decision to publish
 * those times live, so the split publication gate does not apply here.
 */
export async function findCompetitorRadioSplits(
  prisma: AppPrismaClient,
  competitor: { id: number; classId?: number | null },
) {
  if (typeof competitor.classId !== 'number') {
    return [];
  }

  const codes = await getCachedRadioControlCodes(prisma, competitor.classId);
  if (codes.length === 0) {
    return [];
  }

  return prisma.split.findMany({
    where: { competitorId: competitor.id, controlCode: { in: codes } },
    orderBy: { time: 'asc' },
  });
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message;
  }

  if (
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message;
  }

  return 'Unexpected error';
}

export async function changeCompetitorStatusForGraphQL(
  prisma: AppPrismaClient,
  auth: GraphQLAuthContext,
  input: StatusChangeInput,
) {
  const { eventId, competitorId, origin, status } = input;
  const { userId } = await requireEventOwnerOrAdmin(prisma, auth, eventId);

  try {
    const statusChangeMessage = await changeEventCompetitorStatus(
      eventId,
      competitorId,
      origin,
      status,
      userId,
    );

    return {
      message: statusChangeMessage,
    };
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
}

export async function updateCompetitorForGraphQL(
  prisma: AppPrismaClient,
  auth: GraphQLAuthContext,
  input: UpdateCompetitorInput,
) {
  const { eventId, competitorId, origin } = input;
  const { userId } = await requireEventOwnerOrAdmin(prisma, auth, eventId);

  const fieldTypes: Record<string, 'number' | 'string' | 'boolean' | 'date'> = {
    classId: 'number',
    firstname: 'string',
    lastname: 'string',
    nationality: 'string',
    registration: 'string',
    license: 'string',
    organisation: 'string',
    shortName: 'string',
    card: 'number',
    bibNumber: 'number',
    startTime: 'date',
    finishTime: 'date',
    time: 'number',
    status: 'string',
    lateStart: 'boolean',
    teamId: 'number',
    leg: 'number',
    note: 'string',
    externalId: 'string',
  };

  const updateData = Object.keys(input).reduce<Record<string, unknown>>((acc, field) => {
    const inputValue = input[field as keyof UpdateCompetitorInput];
    const fieldType = fieldTypes[field];

    if (inputValue !== undefined && fieldType) {
      switch (fieldType) {
        case 'number':
          acc[field] = parseInt(String(inputValue), 10);
          break;
        case 'boolean':
          acc[field] = Boolean(inputValue);
          break;
        case 'date':
          acc[field] = new Date(inputValue as string | Date);
          break;
        default:
          acc[field] = inputValue;
      }
    }

    return acc;
  }, {});

  try {
    const updateCompetitorMessage = await updateCompetitor(
      eventId,
      competitorId,
      origin,
      updateData,
      userId,
    );

    return {
      message: updateCompetitorMessage.message,
    };
  } catch (error) {
    // Keep the code (SLOT_TAKEN, START_LIST_LOCKED, …) for the resolver.
    if (error instanceof ConflictError) throw error;
    throw new Error(getErrorMessage(error));
  }
}

export async function createCompetitorForGraphQL(
  prisma: AppPrismaClient,
  auth: GraphQLAuthContext,
  input: StoreCompetitorInput,
) {
  const { eventId, origin, ...competitorData } = input;
  const { userId } = await requireEventOwnerOrAdmin(prisma, auth, eventId);

  try {
    const storeCompetitorResponse = await storeCompetitor(eventId, competitorData, userId, origin);

    return {
      message: 'Competitor successfully added',
      competitor: storeCompetitorResponse.competitor,
    };
  } catch (error) {
    throw new Error(getErrorMessage(error));
  }
}

export function subscribeCompetitorsByClassUpdated(
  prisma: AppPrismaClient,
  classId: number,
  pubsub: typeof defaultPubsub = defaultPubsub,
): AsyncIterable<CompetitorsByClassUpdatedPayload> {
  return subscribeWithInitial<CompetitorsByClassUpdatedPayload, CompetitorsByClassUpdatedPayload>(
    `${COMPETITORS_BY_CLASS_UPDATED}_${classId}`,
    async () => ({
      competitorsByClassUpdated: await findCompetitorsByClassWithLegacyShape(
        prisma,
        classId,
        false,
      ),
    }),
    (payload) => payload,
    pubsub,
  );
}

export function subscribeCompetitorUpdated(
  eventId: string,
  pubsub: typeof defaultPubsub = defaultPubsub,
) {
  return pubsub.asyncIterableIterator(
    `${COMPETITOR_UPDATED}_${eventId}`,
  ) as AsyncIterable<CompetitorUpdatedPayload>;
}
