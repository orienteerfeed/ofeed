import { readoutWritesResults } from '@repo/event-core';
import type { SiacBatteryEvidence } from '@repo/shared';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuthzError, type AuthzAuthContext } from '../../utils/authz.js';
import { requireEventPermission } from '../organizer/access.service.js';
import {
  evaluateReadout,
  loadReadoutContext,
  parseReadoutEvidence,
  type ReadoutReason,
  type ReadoutSplit,
} from './readout-result.js';
import {
  compareSplits,
  type ClassRun,
  type LegStanding,
  type SplitStanding,
} from './split-standings.js';

export const READOUT_STATUSES = [
  'ASSIGNED',
  'UNKNOWN_CARD',
  'AMBIGUOUS',
  'DUPLICATE',
  'VOIDED',
] as const;
export type ReadoutStatusFilter = (typeof READOUT_STATUSES)[number];
export const MAX_READOUTS_PER_PAGE = 200;

export interface ReadoutListItem {
  id: string;
  commandId: string;
  transponderId: string;
  deviceId: string;
  readAt: string;
  status: ReadoutStatusFilter;
  punchCount: number;
  competitor: {
    id: number;
    firstname: string;
    lastname: string;
    registration: string;
    className: string;
    /** Current result of the competitor (set by the readout unless kept). */
    status: string;
    time: number | null;
  } | null;
}

function punchCount(evidence: unknown): number {
  if (evidence && typeof evidence === 'object' && 'punches' in evidence) {
    const punches = (evidence as { punches: unknown }).punches;
    if (Array.isArray(punches)) return punches.length;
  }
  return 0;
}

/**
 * Recent readouts of an event, newest first, with the assigned competitor.
 * Returns no raw evidence: only what a readout workstation needs to show.
 */
export async function listReadouts(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
  options: { status?: ReadoutStatusFilter; limit: number },
): Promise<ReadoutListItem[]> {
  await requireEventPermission(db, auth, eventId, 'results.read');
  const take = Math.min(Math.max(options.limit, 1), MAX_READOUTS_PER_PAGE);
  const rows = await db.cardReadout.findMany({
    // Voided (removed) readouts are listed only when asked for.
    where: { eventId, status: options.status ?? { not: 'VOIDED' } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take,
    select: {
      id: true,
      commandId: true,
      transponderId: true,
      deviceId: true,
      readAt: true,
      status: true,
      evidence: true,
      competitorId: true,
    },
  });
  const competitorIds = [
    ...new Set(rows.map((row) => row.competitorId).filter((id): id is number => id !== null)),
  ];
  const competitors =
    competitorIds.length === 0
      ? []
      : await db.competitor.findMany({
          where: { id: { in: competitorIds }, class: { eventId } },
          select: {
            id: true,
            firstname: true,
            lastname: true,
            registration: true,
            status: true,
            time: true,
            class: { select: { name: true } },
          },
        });
  const byId = new Map(competitors.map((competitor) => [competitor.id, competitor]));
  return rows.map((row) => {
    const competitor = row.competitorId === null ? undefined : byId.get(row.competitorId);
    return {
      id: row.id,
      commandId: row.commandId,
      transponderId: row.transponderId,
      deviceId: row.deviceId,
      readAt: row.readAt.toISOString(),
      status: row.status as ReadoutStatusFilter,
      punchCount: punchCount(row.evidence),
      competitor: competitor
        ? {
            id: competitor.id,
            firstname: competitor.firstname,
            lastname: competitor.lastname,
            registration: competitor.registration,
            className: competitor.class.name,
            status: competitor.status,
            time: competitor.time,
          }
        : null,
    };
  });
}

export interface ReadoutReceipt {
  readoutId: string;
  commandId: string;
  transponderId: string;
  readAt: string;
  readoutStatus: ReadoutStatusFilter;
  timeZone: string;
  /** The card is in the rental card list of the event. */
  rentalCard: boolean;
  competitor: {
    id: number;
    firstname: string;
    lastname: string;
    registration: string;
    bibNumber: number | null;
    organisation: string | null;
    className: string;
  } | null;
  /** Evaluation of this readout; null without an assigned competitor or readable evidence. */
  result: {
    /** Competitor status stored now. */
    status: string;
    /** Status this readout gives. */
    evaluatedStatus: string;
    statusKept: boolean;
    /** False when timing software owns the results (data source). */
    resultsWritten: boolean;
    course: { id: number; name: string; length: number | null; climb: number | null } | null;
    startMs: number | null;
    finishMs: number | null;
    officialTimeMs: number | null;
    /** Place among OK results of the class, with the time behind the leader. */
    position: number | null;
    behindMs: number | null;
    /** Competitors of the class with a finish time, this one included. */
    finishedCount: number;
    /** Course splits with places and losses against the OK results of the class. */
    splits: Array<ReadoutSplit & SplitStanding>;
    /** Last control to the finish. */
    finishLeg: (LegStanding & { legMs: number }) | null;
    /** Sum of the time lost to the best leg times of the class. */
    lossToBestSplitsMs: number | null;
    /** Pace over the course length. */
    paceMsPerKm: number | null;
    extraPunches: Array<{ controlCode: number; timeMs: number | null }>;
    reasons: ReadoutReason[];
  } | null;
  /** Card content as read: start, finish and every punch in card order. */
  card: {
    cardType: string | null;
    /** SIAC only, when the reader reported it. */
    battery: SiacBatteryEvidence | null;
    startMs: number | null;
    finishMs: number | null;
    checkMs: number | null;
    punches: Array<{ controlCode: number; timeMs: number | null }>;
  } | null;
}

/** OK results of the class without the given competitor, with their splits. */
async function loadClassRuns(
  db: AppPrismaClient,
  classId: number,
  competitorId: number,
): Promise<ClassRun[]> {
  const where = { classId, status: 'OK', time: { not: null }, id: { not: competitorId } } as const;
  const [competitors, splits] = await Promise.all([
    db.competitor.findMany({ where, select: { id: true, time: true } }),
    db.split.findMany({
      where: { competitor: where },
      orderBy: { id: 'asc' },
      select: { competitorId: true, controlCode: true, time: true },
    }),
  ]);
  const runs = new Map<number, { time: number; splits: ClassRun['splits'][number][] }>();
  for (const { id, time } of competitors) if (time !== null) runs.set(id, { time, splits: [] });
  for (const { competitorId: id, controlCode, time } of splits) {
    runs.get(id)?.splits.push({ controlCode, time });
  }
  return [...runs.values()];
}

async function isRentalCard(
  db: AppPrismaClient,
  eventId: string,
  transponderId: string,
): Promise<boolean> {
  const cardNumber = /^si:(\d{1,9})$/.exec(transponderId)?.[1];
  if (cardNumber === undefined) return false;
  const card = await db.eventRentalCard.findUnique({
    where: { eventId_cardNumber: { eventId, cardNumber: Number(cardNumber) } },
    select: { active: true },
  });
  return card?.active ?? false;
}

/**
 * Split receipt of one readout for the readout workstation and printing:
 * the evaluation against the course, the reasons of a fault, the place and
 * the comparison with the other results of the class.
 */
export async function getReadoutReceipt(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
  readoutId: string,
): Promise<ReadoutReceipt> {
  await requireEventPermission(db, auth, eventId, 'results.read');
  const readout = await db.cardReadout.findFirst({
    where: { eventId, OR: [{ id: readoutId }, { commandId: readoutId }] },
    select: {
      id: true,
      commandId: true,
      transponderId: true,
      readAt: true,
      status: true,
      evidence: true,
      competitorId: true,
      event: { select: { timezone: true, dataSource: true } },
    },
  });
  if (!readout) throw new AuthzError('Readout not found', 404);
  const evidence = parseReadoutEvidence(readout.evidence);
  const competitor =
    readout.competitorId === null
      ? null
      : await db.competitor.findFirst({
          where: { id: readout.competitorId, class: { eventId } },
          select: {
            id: true,
            firstname: true,
            lastname: true,
            registration: true,
            bibNumber: true,
            classId: true,
            status: true,
            time: true,
            organisation: { select: { name: true } },
            class: { select: { name: true } },
          },
        });

  let result: ReadoutReceipt['result'] = null;
  if (competitor && evidence) {
    const context = await loadReadoutContext(
      db as unknown as Prisma.TransactionClient,
      eventId,
      competitor.id,
    );
    if (context) {
      const evaluation = evaluateReadout({ ...context.input, evidence });
      const resultsWritten = readoutWritesResults(context.dataSource);
      if (!resultsWritten) evaluation.reasons.push({ code: 'EXTERNAL_RESULTS' });
      let position: number | null = null;
      let behindMs: number | null = null;
      if (competitor.status === 'OK' && competitor.time !== null) {
        const [faster, leader] = await Promise.all([
          db.competitor.count({
            where: { classId: competitor.classId, status: 'OK', time: { lt: competitor.time } },
          }),
          db.competitor.aggregate({
            where: { classId: competitor.classId, status: 'OK', time: { not: null } },
            _min: { time: true },
          }),
        ]);
        position = faster + 1;
        behindMs = leader._min.time === null ? null : (competitor.time - leader._min.time) * 1000;
      }
      const [finishedCount, classRuns] = await Promise.all([
        db.competitor.count({
          where: { classId: competitor.classId, finishTime: { not: null } },
        }),
        loadClassRuns(db, competitor.classId, competitor.id),
      ]);
      const standings = compareSplits(evaluation, classRuns);
      const courseLength = evaluation.course?.length ?? null;
      result = {
        status: competitor.status,
        evaluatedStatus: evaluation.evaluatedStatus,
        statusKept: evaluation.statusKept,
        resultsWritten,
        course: evaluation.course,
        startMs: evaluation.startMs,
        finishMs: evaluation.finishMs,
        officialTimeMs: evaluation.officialTimeMs,
        position,
        behindMs,
        finishedCount,
        splits: evaluation.splits.map((split, index) => ({
          ...split,
          ...(standings.splits[index] ?? { place: null, legPlace: null, legLossMs: null }),
        })),
        finishLeg: standings.finish,
        lossToBestSplitsMs: standings.lossToBestSplitsMs,
        paceMsPerKm:
          courseLength && evaluation.officialTimeMs !== null
            ? Math.round((evaluation.officialTimeMs * 1000) / courseLength)
            : null,
        extraPunches: evaluation.extraPunches,
        reasons: evaluation.reasons,
      };
    }
  }

  return {
    readoutId: readout.id,
    commandId: readout.commandId,
    transponderId: readout.transponderId,
    readAt: readout.readAt.toISOString(),
    readoutStatus: readout.status as ReadoutStatusFilter,
    timeZone: readout.event.timezone,
    rentalCard: await isRentalCard(db, eventId, readout.transponderId),
    competitor: competitor
      ? {
          id: competitor.id,
          firstname: competitor.firstname,
          lastname: competitor.lastname,
          registration: competitor.registration,
          bibNumber: competitor.bibNumber,
          organisation: competitor.organisation?.name ?? null,
          className: competitor.class.name,
        }
      : null,
    result,
    card: evidence
      ? {
          cardType: evidence.cardType ?? null,
          battery: evidence.battery ?? null,
          startMs: evidence.start?.timeMs ?? null,
          finishMs: evidence.finish?.timeMs ?? null,
          checkMs: evidence.check?.timeMs ?? null,
          punches: evidence.punches.map((punch) => ({
            controlCode: punch.controlCode,
            timeMs: punch.timeMs,
          })),
        }
      : null,
  };
}
