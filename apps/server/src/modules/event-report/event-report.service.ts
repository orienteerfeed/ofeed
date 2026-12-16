import { competitionRanks, type EventPermission } from '@repo/event-core';

import type { AppPrismaClient } from '../../db/prisma-client.js';
import { ConflictError, NotFoundError } from '../../exceptions/index.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { logger } from '../../lib/logging.js';
import { AuthzError, type AuthzAuthContext } from '../../utils/authz.js';
import { controlCodeOf, loadControlAliases } from '../course/control-codes.js';
import { entryBalance } from '../operations/office.service.js';
import { requireEventPermission } from '../organizer/access.service.js';
import { NOT_DRAWN_STATUSES, parseRevisionContent } from '../start-list/start-list.model.js';

/** Data of the organizer print reports (docs/specs/event-print-reports.md). */

export const EVENT_REPORT_TYPES = [
  'START_LIST',
  'RESULTS',
  'SPLITS',
  'ON_COURSE',
  'PAYMENTS',
] as const;
export type EventReportType = (typeof EVENT_REPORT_TYPES)[number];

/** Least privilege: `reports.print` plus the read permission of the data. */
const REPORT_PERMISSIONS: Record<EventReportType, EventPermission> = {
  START_LIST: 'startlist.read',
  RESULTS: 'results.read',
  SPLITS: 'results.read',
  ON_COURSE: 'competitors.read',
  PAYMENTS: 'payments.read',
};

export const ON_COURSE_REASONS = ['STARTED', 'EXPECTED', 'UNKNOWN_START'] as const;
export type OnCourseReason = (typeof ON_COURSE_REASONS)[number];

export interface EventReportClass {
  id: number;
  name: string;
  length: number | null;
  climb: number | null;
  controlsCount: number | null;
  resultListMode: string | null;
  /** Corridor of the published start list, otherwise the class start name. */
  startPlace: string | null;
  /** Competitors belong to teams; results and splits leave the class out. */
  teams: boolean;
  /** Control codes of the one course everybody runs; empty without one. */
  controls: string[];
}

export interface EventReportCompetitor {
  id: number;
  classId: number;
  firstname: string;
  lastname: string;
  organisation: string | null;
  registration: string;
  card: number | null;
  bibNumber: number | null;
  startTime: Date | null;
  team: string | null;
  leg: number | null;
  status: string;
  timeSeconds: number | null;
  rank: number | null;
  timeBehindSeconds: number | null;
  splits: { controlCode: string; timeSeconds: number | null }[];
  onCourse: OnCourseReason | null;
  lastControl: string | null;
}

export interface EventReportPayment {
  entryId: string;
  paymentReference: string;
  contactFirstname: string;
  contactLastname: string;
  currency: string;
  totalMinor: number;
  receivedMinor: number;
  outstandingMinor: number;
  competitors: string[];
}

/** A start slot of a class that nobody holds (late entries can claim it). */
export interface EventReportVacancy {
  classId: number;
  startTime: Date;
}

export interface EventReport {
  type: EventReportType;
  generatedAt: Date;
  timezone: string;
  /** Start 00: of the published start list, otherwise the event date and time. */
  zeroTime: Date;
  resultsOfficialAt: Date | null;
  classes: EventReportClass[];
  competitors: EventReportCompetitor[];
  /** Vacant start slots; only the start list reports them. */
  vacancies: EventReportVacancy[];
  payments: EventReportPayment[];
}

const competitorSelect = {
  id: true,
  classId: true,
  firstname: true,
  lastname: true,
  organisation: { select: { name: true } },
  registration: true,
  card: true,
  bibNumber: true,
  startTime: true,
  finishTime: true,
  team: { select: { name: true } },
  leg: true,
  status: true,
  time: true,
} satisfies Prisma.CompetitorSelect;

type CompetitorRow = Prisma.CompetitorGetPayload<{ select: typeof competitorSelect }>;
type SplitRow = { controlCode: number; time: number | null };

export async function getEventReport(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: { eventId: string; type: EventReportType },
  now = new Date(),
): Promise<EventReport> {
  const { eventId, type } = input;
  const access = await requireEventPermission(db, auth, eventId, REPORT_PERMISSIONS[type]);
  if (!access.permissions.has('reports.print')) {
    throw new AuthzError('Missing event permission: reports.print', 403);
  }
  const event = await db.event.findUnique({
    where: { id: eventId },
    select: { timezone: true, resultsOfficialAt: true, date: true },
  });
  if (!event) throw new NotFoundError('Event not found');
  const report: EventReport = {
    type,
    generatedAt: now,
    timezone: event.timezone,
    zeroTime: event.date,
    resultsOfficialAt: event.resultsOfficialAt,
    classes: [],
    competitors: [],
    vacancies: [],
    payments: [],
  };
  if (type === 'PAYMENTS') {
    return { ...report, payments: await outstandingPayments(db, eventId) };
  }

  const published = await publishedStartList(db, eventId);
  const classes = await loadClasses(db, eventId, published.places);
  switch (type) {
    case 'START_LIST':
      return {
        ...report,
        zeroTime: published.zeroTime ?? event.date,
        classes,
        competitors: await startList(db, eventId),
        vacancies: await vacancies(db, eventId),
      };
    case 'ON_COURSE':
      return { ...report, classes, competitors: await onCourse(db, eventId, now) };
    default:
      return { ...report, classes, competitors: await results(db, eventId, classes, type) };
  }
}

// ─── Classes ────────────────────────────────────────────────────────────────

async function loadClasses(
  db: AppPrismaClient,
  eventId: string,
  corridors: ReadonlyMap<number, string>,
): Promise<EventReportClass[]> {
  const rows = await db.class.findMany({
    where: { eventId },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      name: true,
      startName: true,
      length: true,
      climb: true,
      controlsCount: true,
      resultListMode: true,
      courseId: true,
      course: {
        select: {
          length: true,
          climb: true,
          controlsCount: true,
          courseControls: {
            orderBy: { sequence: 'asc' },
            select: { controlCode: true, type: true },
          },
        },
      },
      courseVariants: { select: { courseId: true } },
      _count: { select: { competitors: { where: { teamId: { not: null } } } } },
    },
  });
  return rows.map((row) => {
    const severalCourses = row.courseVariants.some((variant) => variant.courseId !== row.courseId);
    return {
      id: row.id,
      name: row.name,
      length: row.course?.length ?? row.length,
      climb: row.course?.climb ?? row.climb,
      controlsCount: row.course?.controlsCount ?? row.controlsCount,
      resultListMode: row.resultListMode,
      startPlace: corridors.get(row.id) ?? (row.startName?.trim() || null),
      teams: row._count.competitors > 0,
      controls: severalCourses
        ? []
        : (row.course?.courseControls ?? [])
            .filter((control) => !control.type || control.type === 'CONTROL')
            .map((control) => control.controlCode),
    };
  });
}

interface PublishedStartList {
  /** Start and corridor name by class id. */
  places: Map<number, string>;
  zeroTime: Date | null;
}

/** The start list that is in force: where each class starts and its start 00. */
async function publishedStartList(
  db: AppPrismaClient,
  eventId: string,
): Promise<PublishedStartList> {
  const row = await db.startListRevision.findFirst({
    where: { eventId, status: { in: ['PUBLISHED', 'LOCKED'] } },
    orderBy: { revision: 'desc' },
  });
  if (!row) return { places: new Map(), zeroTime: null };
  try {
    const { config } = parseRevisionContent(row).generation;
    // With several starts the place is "Start · corridor".
    const starts = new Map(config.starts.map((start) => [start.id, start.name]));
    const names = new Map(
      config.corridors.map((corridor) => {
        const start =
          config.starts.length > 1 ? starts.get(corridor.startLocationId ?? '') : undefined;
        return [corridor.id, start ? `${start} · ${corridor.name}` : corridor.name] as const;
      }),
    );
    return {
      places: new Map(
        config.classes.flatMap((item) => {
          const name = names.get(item.corridorId);
          return name ? [[Number(item.classId), name] as const] : [];
        }),
      ),
      zeroTime: new Date(config.zeroTimeMs),
    };
  } catch (error) {
    // A start list must stay printable on race day; only the corridor is lost.
    if (!(error instanceof ConflictError)) throw error;
    logger.warn('Published start list revision is unreadable; report without corridors', {
      eventId,
      revision: row.revision,
    });
    return { places: new Map(), zeroTime: null };
  }
}

async function vacancies(db: AppPrismaClient, eventId: string): Promise<EventReportVacancy[]> {
  return db.startSlotVacancy.findMany({
    where: { class: { eventId } },
    orderBy: [{ startTime: 'asc' }, { classId: 'asc' }],
    select: { classId: true, startTime: true },
  });
}

// ─── Competitors ────────────────────────────────────────────────────────────

function toCompetitor(row: CompetitorRow): EventReportCompetitor {
  return {
    id: row.id,
    classId: row.classId,
    firstname: row.firstname,
    lastname: row.lastname,
    organisation: row.organisation?.name ?? null,
    registration: row.registration,
    card: row.card,
    bibNumber: row.bibNumber,
    startTime: row.startTime,
    team: row.team?.name ?? null,
    leg: row.leg,
    status: row.status,
    timeSeconds: null,
    rank: null,
    timeBehindSeconds: null,
    splits: [],
    onCourse: null,
    lastControl: null,
  };
}

async function startList(db: AppPrismaClient, eventId: string): Promise<EventReportCompetitor[]> {
  const rows = await db.competitor.findMany({
    where: { class: { eventId }, status: { notIn: [...NOT_DRAWN_STATUSES] } },
    orderBy: [{ startTime: 'asc' }, { lastname: 'asc' }, { firstname: 'asc' }, { id: 'asc' }],
    select: competitorSelect,
  });
  return rows.map(toCompetitor);
}

async function results(
  db: AppPrismaClient,
  eventId: string,
  classes: readonly EventReportClass[],
  type: 'RESULTS' | 'SPLITS',
): Promise<EventReportCompetitor[]> {
  const individual = classes.filter(
    (item) => !item.teams && (type === 'RESULTS' || item.resultListMode !== 'UnorderedNoTimes'),
  );
  const rows = await db.competitor.findMany({
    where: {
      classId: { in: individual.map((item) => item.id) },
      class: { eventId },
      status: { notIn: [...NOT_DRAWN_STATUSES] },
    },
    orderBy: [{ lastname: 'asc' }, { firstname: 'asc' }, { id: 'asc' }],
    select: {
      ...competitorSelect,
      ...(type === 'SPLITS' ? { splits: { select: { controlCode: true, time: true } } } : {}),
    },
  });
  const byClass = new Map<number, (CompetitorRow & { splits?: SplitRow[] })[]>();
  for (const row of rows) {
    const list = byClass.get(row.classId);
    if (list) list.push(row);
    else byClass.set(row.classId, [row]);
  }
  return individual.flatMap((item) => rankClass(item, byClass.get(item.id) ?? []));
}

const isRanked = (row: CompetitorRow) => row.status === 'OK' && row.time !== null && row.time > 0;

/** Ranked competitors first; the modes hide what the public results hide. */
function rankClass(
  item: EventReportClass,
  rows: readonly (CompetitorRow & { splits?: SplitRow[] })[],
): EventReportCompetitor[] {
  const ordered = item.resultListMode !== 'Unordered' && item.resultListMode !== 'UnorderedNoTimes';
  const showTimes = item.resultListMode !== 'UnorderedNoTimes';
  const convert = (row: (typeof rows)[number]): EventReportCompetitor => ({
    ...toCompetitor(row),
    startTime: showTimes ? row.startTime : null,
    timeSeconds: showTimes && row.time !== null && row.time > 0 ? row.time : null,
    splits: alignSplits(row.splits ?? [], item.controls),
  });
  if (!ordered) return rows.map(convert);
  const ranked = rows.filter(isRanked).sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
  const ranks = competitionRanks(
    ranked.map((row) => row.time ?? 0),
    true,
  );
  const best = ranked[0]?.time ?? 0;
  return [
    ...ranked.map((row, index) => ({
      ...convert(row),
      rank: ranks[index] ?? null,
      timeBehindSeconds: (row.time ?? 0) - best,
    })),
    ...rows.filter((row) => !isRanked(row)).map(convert),
  ];
}

/**
 * One entry per course control, null when it has no time. A control visited
 * twice takes its splits in time order. Without a course: all by time.
 */
export function alignSplits(
  splits: readonly SplitRow[],
  controls: readonly string[],
): EventReportCompetitor['splits'] {
  const timed = splits
    .filter((split) => split.time !== null)
    .sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
  if (controls.length === 0) {
    return timed.map((split) => ({
      controlCode: String(split.controlCode),
      timeSeconds: split.time,
    }));
  }
  const used = new Set<SplitRow>();
  return controls.map((code) => {
    const split = timed.find((item) => !used.has(item) && String(item.controlCode) === code);
    if (split) used.add(split);
    return { controlCode: code, timeSeconds: split?.time ?? null };
  });
}

/** Everybody who has no finish and may be in the terrain. */
async function onCourse(
  db: AppPrismaClient,
  eventId: string,
  now: Date,
): Promise<EventReportCompetitor[]> {
  const unfinished: Prisma.CompetitorWhereInput = {
    class: { eventId },
    finishTime: null,
    time: null,
    status: { in: ['Active', 'Inactive', 'DidNotStart'] },
  };
  const [rows, punches, aliases] = await Promise.all([
    db.competitor.findMany({
      where: unfinished,
      orderBy: [{ startTime: 'asc' }, { lastname: 'asc' }, { firstname: 'asc' }, { id: 'asc' }],
      select: {
        ...competitorSelect,
        splits: { where: { time: { not: null } }, select: { controlCode: true, time: true } },
      },
    }),
    db.punch.findMany({
      where: { eventId, superseded: false, competitor: unfinished },
      orderBy: { punchTime: 'asc' },
      select: { competitorId: true, controlCode: true },
    }),
    loadControlAliases(db, eventId),
  ]);
  // Ordered by time, so the last punch wins.
  const lastPunch = new Map(
    punches.map((punch) => [punch.competitorId, controlCodeOf(aliases, punch.controlCode)]),
  );
  return rows.flatMap((row) => {
    const lastSplit = [...row.splits].sort((a, b) => (b.time ?? 0) - (a.time ?? 0))[0];
    const lastControl = lastPunch.get(row.id) ?? lastSplit?.controlCode ?? null;
    const reason = onCourseReason(row, lastControl !== null, now);
    if (!reason) return [];
    return [
      {
        ...toCompetitor(row),
        onCourse: reason,
        lastControl: lastControl === null ? null : String(lastControl),
      },
    ];
  });
}

function onCourseReason(row: CompetitorRow, punched: boolean, now: Date): OnCourseReason | null {
  if (punched || row.status === 'Active') return 'STARTED';
  if (row.status === 'DidNotStart') return null;
  if (row.startTime === null) return 'UNKNOWN_START';
  return row.startTime <= now ? 'EXPECTED' : null;
}

// ─── Payments ───────────────────────────────────────────────────────────────

async function outstandingPayments(
  db: AppPrismaClient,
  eventId: string,
): Promise<EventReportPayment[]> {
  const rows = await db.entry.findMany({
    where: { eventId, status: { notIn: ['REJECTED', 'CANCELLED'] } },
    orderBy: [{ contactLastname: 'asc' }, { contactFirstname: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      paymentReference: true,
      paid: true,
      contactFirstname: true,
      contactLastname: true,
      currency: true,
      totalAmount: true,
      payments: { select: { amount: true, currency: true } },
      items: {
        where: { actionKey: 'NEW_ENTRY' },
        orderBy: { id: 'asc' },
        select: { firstname: true, lastname: true, class: { select: { name: true } } },
      },
    },
  });
  return rows.flatMap((row) => {
    const balance = entryBalance(row);
    if (balance.outstandingMinor === 0) return [];
    return [
      {
        entryId: String(row.id),
        paymentReference: row.paymentReference,
        contactFirstname: row.contactFirstname,
        contactLastname: row.contactLastname,
        currency: row.currency,
        totalMinor: balance.totalMinor,
        receivedMinor: balance.receivedMinor,
        outstandingMinor: balance.outstandingMinor,
        competitors: row.items.map(
          (item) => `${item.lastname} ${item.firstname} (${item.class.name})`,
        ),
      },
    ];
  });
}
