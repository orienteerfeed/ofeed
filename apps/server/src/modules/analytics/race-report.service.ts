import type { RaceReport, RaceReportUnavailableReason } from '@repo/shared';

import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { GraphQLAuthContext } from '../../graphql/context.types.js';
import type { AuthzAuthContext } from '../../utils/authz.js';
import { isRelayDiscipline } from '../../utils/relay.js';
import { getAuthenticatedJwtUserId } from '../user/user.service.js';
import {
  EventNotVisibleError,
  resolveClassVisibility,
  resolveEventVisibility,
  type ClassVisibility,
  type EventVisibility,
} from '../visibility/event-visibility.policy.js';
import { findLinkedRegistration } from './linked-registration.js';
import {
  ANALYTICS_METHODOLOGY,
  MIN_REFERENCE_SAMPLE,
  rankOf,
  type AnalyticsCompetitor,
} from './race-analytics.js';
import { EMPTY_ANALYSIS, analyzeRaceReport } from './race-report.js';

/** Larger classes are reported as unavailable; a truncated reference field would mislead. */
export const MAX_REPORT_CLASS_SIZE = 1500;

/** Null for anything the caller may not know about, so IDs cannot be probed. */
async function visibleEvent(
  prisma: AppPrismaClient,
  auth: GraphQLAuthContext,
  eventId: string,
): Promise<EventVisibility | null> {
  try {
    const visibility = await resolveEventVisibility(prisma, auth as AuthzAuthContext, eventId, {
      allowStaffAccess: true,
    });
    return visibility.canReadResults ? visibility : null;
  } catch (error) {
    if (error instanceof EventNotVisibleError) return null;
    throw error;
  }
}

function policyReason(visibility: ClassVisibility): RaceReportUnavailableReason | null {
  if (visibility.analyticsAllowed) return null;
  switch (visibility.splitsReason) {
    case 'HIDDEN_BY_RESULT_MODE':
      return 'HIDDEN_BY_RESULT_MODE';
    case 'WAITING_FOR_LAST_START':
      return 'SPLITS_WAITING_FOR_LAST_START';
    case 'WAITING_FOR_SCHEDULED':
      return 'SPLITS_WAITING_FOR_SCHEDULED';
    case 'DISABLED':
      return 'SPLITS_DISABLED';
    default:
      // Splits are public, but an unordered list must not be turned into a ranking.
      return 'UNORDERED_RESULTS';
  }
}

export async function findRaceReport(
  prisma: AppPrismaClient,
  auth: GraphQLAuthContext,
  input: { eventId: string; competitorId: number },
): Promise<RaceReport | null> {
  const visibility = await visibleEvent(prisma, auth, input.eventId);
  if (!visibility) return null;

  const target = await prisma.competitor.findFirst({
    where: { id: input.competitorId, class: { eventId: visibility.eventId } },
    select: {
      classId: true,
      class: {
        select: {
          id: true,
          name: true,
          resultListMode: true,
          event: {
            select: {
              name: true,
              discipline: true,
              eventFormat: true,
              splitPublicationAt: true,
            },
          },
        },
      },
    },
  });
  if (!target) return null;
  const { class: cls } = target;

  const classVisibility = (await resolveClassVisibility(prisma, visibility, [cls])).get(cls.id)!;
  const reason: RaceReportUnavailableReason | null = isRelayDiscipline(cls.event.discipline)
    ? 'UNSUPPORTED_RELAY'
    : cls.event.eventFormat === 'ScoreO'
    ? 'UNSUPPORTED_SCORE_O'
    : policyReason(classVisibility);

  const rows = await prisma.competitor.findMany({
    where: { classId: cls.id },
    select: {
      id: true,
      firstname: true,
      lastname: true,
      status: true,
      time: true,
      organisation: { select: { name: true } },
    },
    orderBy: [{ lastname: 'asc' }, { firstname: 'asc' }, { id: 'asc' }],
  });
  const own = rows.find((row) => row.id === input.competitorId);
  if (!own) return null;

  const rankedTimes = rows.flatMap((row) =>
    row.status === 'OK' && row.time !== null && row.time > 0 ? [row.time] : [],
  );
  const ranked = own.status === 'OK' && own.time !== null && own.time > 0;
  const result = {
    timeSeconds: classVisibility.showTimes ? own.time : null,
    position: classVisibility.showRanks && ranked ? rankOf(own.time!, rankedTimes) : null,
    rankedCount: classVisibility.showRanks ? rankedTimes.length : null,
  };

  let unavailableReason = reason;
  let analysis = EMPTY_ANALYSIS;
  // Splits are only queried once the policy allowed analytics.
  if (!unavailableReason && rows.length > MAX_REPORT_CLASS_SIZE) {
    unavailableReason = 'CLASS_TOO_LARGE';
  }
  if (!unavailableReason) {
    const splits = await prisma.split.findMany({
      where: { competitor: { classId: cls.id } },
      select: { competitorId: true, controlCode: true, time: true },
      orderBy: { id: 'asc' },
    });
    const byCompetitor = new Map<number, Array<{ controlCode: number; time: number | null }>>();
    for (const { competitorId, controlCode, time } of splits) {
      const list = byCompetitor.get(competitorId) ?? [];
      list.push({ controlCode, time });
      byCompetitor.set(competitorId, list);
    }
    const field: AnalyticsCompetitor[] = rows.map((row) => ({
      id: row.id,
      name: `${row.firstname} ${row.lastname}`.trim(),
      status: row.status,
      time: row.time,
      splits: byCompetitor.get(row.id) ?? [],
    }));
    const competitor = field.find((entry) => entry.id === own.id)!;
    if (competitor.splits.some((split) => split.time !== null)) {
      analysis = analyzeRaceReport(competitor, field, result);
    } else {
      unavailableReason = 'NO_SPLITS';
    }
  }

  const waiting =
    unavailableReason === 'SPLITS_WAITING_FOR_SCHEDULED'
      ? cls.event.splitPublicationAt?.toISOString()
      : null;

  return {
    eventId: visibility.eventId,
    eventName: cls.event.name,
    classId: cls.id,
    className: cls.name,
    competitor: {
      id: own.id,
      firstname: own.firstname,
      lastname: own.lastname,
      organisation: own.organisation?.name ?? null,
      status: own.status,
    },
    result,
    unavailableReason,
    splitsPublishAt: waiting ?? null,
    ...analysis,
    methodology: {
      ...ANALYTICS_METHODOLOGY,
      limitations: [...ANALYTICS_METHODOLOGY.limitations],
      minReferenceSample: MIN_REFERENCE_SAMPLE,
    },
    classCompetitors: rows.map(({ id, firstname, lastname }) => ({ id, firstname, lastname })),
  };
}

/** The signed-in user's entry in an event, only when exactly one matches. */
export async function findMyRaceCompetitorId(
  prisma: AppPrismaClient,
  auth: GraphQLAuthContext,
  eventId: string,
): Promise<number | null> {
  if (!auth.isAuthenticated || auth.type !== 'jwt') return null;
  const identity = await findLinkedRegistration(prisma, getAuthenticatedJwtUserId(auth));
  if (!identity) return null;

  const visibility = await visibleEvent(prisma, auth, eventId);
  if (!visibility) return null;
  const event = await prisma.event.findUnique({
    where: { id: visibility.eventId },
    select: { date: true, externalSource: true },
  });
  if (!event || (event.externalSource !== null && event.externalSource !== 'ORIS')) return null;

  const registration = await identity.inYear(event.date.getUTCFullYear());
  if (!registration) return null;

  const matches = await prisma.competitor.findMany({
    where: { class: { eventId: visibility.eventId }, registration },
    select: { id: true },
    take: 2,
  });
  return matches.length === 1 ? matches[0]?.id ?? null : null;
}
