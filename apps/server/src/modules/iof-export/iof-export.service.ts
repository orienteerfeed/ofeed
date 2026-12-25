import {
  bufferXmlChunks,
  buildIofCourseData,
  buildIofEntryList,
  buildIofResultList,
  buildIofStartList,
  serializeXmlDocument,
  type EventPermission,
  type IofClassStatus,
  type IofControlType,
  type IofEventForm,
  type IofExportClass,
  type IofExportCompetitor,
  type IofExportControl,
  type IofExportCourse,
  type IofExportEvent,
  type IofExportHeader,
  type IofExportOrganisation,
  type IofExportTeam,
  type IofIdValue,
  type IofMapUnit,
  type IofRaceDiscipline,
  type IofResultStatus,
  type IofSimpleCourse,
  type IofSpecialInstruction,
} from '@repo/event-core';
import env from '../../config/env.js';
import { OPENAPI_CONFIG } from '../../config/openapi.js';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import { NotFoundError } from '../../exceptions/index.js';
import type { AuthzAuthContext } from '../../utils/authz.js';
import { normalizeCountryAlpha3 } from '../../utils/country-code.js';
import { requireEventPermission } from '../organizer/access.service.js';

/** IOF XML 3.0 export (ADR 0023, docs/specs/iof-xml-export.md). */

export const IOF_EXPORT_DOCUMENTS = [
  'start-list',
  'result-list',
  'course-data',
  'entry-list',
] as const;
export type IofExportDocument = (typeof IOF_EXPORT_DOCUMENTS)[number];

export function isIofExportDocument(value: string): value is IofExportDocument {
  return (IOF_EXPORT_DOCUMENTS as readonly string[]).includes(value);
}

/** Least privilege: each document needs the read permission of its data. */
export const IOF_EXPORT_PERMISSIONS: Record<IofExportDocument, EventPermission> = {
  'start-list': 'startlist.read',
  'result-list': 'results.read',
  'course-data': 'courses.read',
  'entry-list': 'entries.read',
};

/** The application version (root package.json), as the API reports it. */
export const OFEED_CREATOR = `OFeed ${OPENAPI_CONFIG.version}`;

/** Id types written for `externalId` values, by event data source (ADR 0022). */
const SOURCE_ID_TYPES: Record<string, string | null> = {
  ORIS: 'ORIS',
  QUICKEVENT: 'QuickEvent',
  MEOS: 'MeOS',
  // An uploaded IOF XML file may come from any system: keep the id untyped.
  IOF_XML: null,
  OFEED: null,
};

const OFEED_ID_TYPE = 'OFeed';
/** Czech-style national registration (three letters, four digits), e.g. ABC1234. */
const REGISTRATION_PATTERN = /^[A-Z]{3}\d{4}$/;

const FRACTION_DIGITS = { SECONDS: 0, TENTHS: 1, HUNDREDTHS: 2 } as const;

const CONTROL_TYPES: Record<string, IofControlType> = {
  CONTROL: 'Control',
  START: 'Start',
  FINISH: 'Finish',
  CROSSING_POINT: 'CrossingPoint',
  END_OF_MARKED_ROUTE: 'EndOfMarkedRoute',
};

const SPECIAL_INSTRUCTIONS: Record<string, IofSpecialInstruction> = {
  NONE: 'None',
  TAPED_ROUTE: 'TapedRoute',
  FUNNEL_TAPED_ROUTE: 'FunnelTapedRoute',
  MANDATORY_CROSSING_POINT: 'MandatoryCrossingPoint',
  MANDATORY_OUT_OF_BOUNDS_AREA_PASSAGE: 'MandatoryOutOfBoundsAreaPassage',
};

const CLASS_STATUSES: Record<string, IofClassStatus> = {
  NORMAL: 'Normal',
  DIVIDED: 'Divided',
  JOINED: 'Joined',
  INVALIDATED: 'Invalidated',
  INVALIDATEDNOFEE: 'InvalidatedNoFee',
};

export function toIofDiscipline(discipline: string): IofRaceDiscipline {
  switch (discipline) {
    case 'SPRINT':
    case 'KNOCKOUT_SPRINT':
    case 'SPRINT_RELAY':
      return 'Sprint';
    case 'MIDDLE':
      return 'Middle';
    case 'LONG':
      return 'Long';
    case 'ULTRALONG':
      return 'Ultralong';
    default:
      return 'Other';
  }
}

export function toIofEventForm(discipline: string): IofEventForm {
  if (discipline === 'RELAY' || discipline === 'SPRINT_RELAY') return 'Relay';
  if (discipline === 'TEAMS') return 'Team';
  return 'Individual';
}

const mapUnit = (unit: string | null | undefined): IofMapUnit | null =>
  unit === 'PX' ? 'px' : unit === 'MM' ? 'mm' : null;

const decimal = (value: { toString(): string } | null | undefined): number | null => {
  if (value === null || value === undefined) return null;
  const parsed = Number(value.toString());
  return Number.isFinite(parsed) ? parsed : null;
};

const text = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

/**
 * Orders splits by the course: each course control takes the first unused
 * split with its code; splits off the course follow by time. Without a course
 * the splits are ordered by time, missing ones last.
 */
export function orderSplitsByCourse<T extends { controlCode: string; time: number | null }>(
  splits: readonly T[],
  courseCodes: readonly string[],
): T[] {
  const byTime = [...splits].sort(
    (a, b) => (a.time ?? Number.POSITIVE_INFINITY) - (b.time ?? Number.POSITIVE_INFINITY),
  );
  if (courseCodes.length === 0) return byTime;
  const used = new Set<T>();
  const ordered: T[] = [];
  for (const code of courseCodes) {
    const split = byTime.find(
      (candidate) => !used.has(candidate) && candidate.controlCode === code,
    );
    if (split) {
      used.add(split);
      ordered.push(split);
    }
  }
  return [...ordered, ...byTime.filter((split) => !used.has(split))];
}

/** Loads the event without an access check: callers authorize first. */
export async function loadIofExportSnapshot(db: AppPrismaClient, eventId: string) {
  const event = await db.event.findUnique({
    where: { id: eventId },
    include: { currency: true },
  });
  if (!event) return null;
  const [classes, competitors, teams, links, entryItems, controls, courses, maps] =
    await Promise.all([
      db.class.findMany({
        where: { eventId },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        include: {
          course: { include: { courseControls: { orderBy: { sequence: 'asc' } } } },
          courseVariants: { include: { course: true } },
        },
      }),
      db.competitor.findMany({
        where: { class: { eventId } },
        orderBy: { id: 'asc' },
        include: {
          organisation: true,
          splits: { select: { controlCode: true, time: true } },
        },
      }),
      db.team.findMany({
        where: { class: { eventId } },
        orderBy: { id: 'asc' },
        include: { organisation: true },
      }),
      db.externalRecordLink.findMany({
        where: { eventId, archivedAt: null },
        select: { provider: true, entityType: true, externalId: true, localId: true },
      }),
      db.entryItem.findMany({
        where: {
          competitorId: { not: null },
          actionKey: 'NEW_ENTRY',
          entry: { status: { notIn: ['REJECTED', 'CANCELLED'] } },
          class: { eventId },
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true, competitorId: true, createdAt: true },
      }),
      db.control.findMany({ where: { eventId }, orderBy: { code: 'asc' } }),
      db.course.findMany({
        where: { eventId, archivedAt: null },
        orderBy: { name: 'asc' },
        include: { courseControls: { orderBy: { sequence: 'asc' } } },
      }),
      db.courseMap.findMany({ where: { eventId }, orderBy: { id: 'asc' } }),
    ]);
  return { event, classes, competitors, teams, links, entryItems, controls, courses, maps };
}

type Snapshot = NonNullable<Awaited<ReturnType<typeof loadIofExportSnapshot>>>;

function linkIndex(snapshot: Snapshot) {
  const index = new Map<string, IofIdValue>();
  for (const link of snapshot.links) {
    index.set(`${link.entityType}:${link.localId}`, {
      value: link.externalId,
      type: link.provider,
    });
  }
  return (entity: 'CLASS' | 'COMPETITOR', localId: number) =>
    index.get(`${entity}:${localId}`) ?? null;
}

function sourceId(snapshot: Snapshot, externalId: string | null | undefined): IofIdValue | null {
  const value = text(externalId);
  if (!value) return null;
  const source = snapshot.event.dataSource ?? null;
  return { value, type: source ? SOURCE_ID_TYPES[source] ?? null : null };
}

function organisationOf(
  snapshot: Snapshot,
  organisation: Snapshot['competitors'][number]['organisation'],
): IofExportOrganisation | null {
  if (!organisation) return null;
  return {
    id: sourceId(snapshot, organisation.externalId) ?? {
      value: String(organisation.id),
      type: OFEED_ID_TYPE,
    },
    name: organisation.name,
    shortName: text(organisation.shortName),
    country: normalizeCountryAlpha3(organisation.nationality) ?? text(organisation.nationality),
  };
}

function eventOf(snapshot: Snapshot): IofExportEvent {
  const { event } = snapshot;
  const details =
    event.organizerDetails &&
    typeof event.organizerDetails === 'object' &&
    !Array.isArray(event.organizerDetails)
      ? (event.organizerDetails as Record<string, unknown>)
      : {};
  const detail = (key: string) =>
    typeof details[key] === 'string' ? text(details[key] as string) : null;
  const organiserName = text(event.organizer) ?? detail('name');
  const hasPosition = event.latitude !== null && event.longitude !== null;
  return {
    id:
      event.externalSource && text(event.externalEventId)
        ? { value: event.externalEventId!.trim(), type: event.externalSource }
        : { value: event.id, type: OFEED_ID_TYPE },
    name: event.name,
    start: event.date,
    form: toIofEventForm(event.discipline),
    organiser: organiserName
      ? {
          name: organiserName,
          address: {
            street: detail('street'),
            zipCode: detail('postalCode'),
            city: detail('city'),
            country: normalizeCountryAlpha3(detail('country')),
          },
        }
      : null,
    race: {
      name: event.name,
      position: hasPosition ? { lat: event.latitude!, lng: event.longitude! } : null,
      discipline: toIofDiscipline(event.discipline),
    },
    urls: event.published
      ? [
          {
            url: `${env.CLIENT_APP_URL.replace(/\/+$/, '')}/events/${encodeURIComponent(event.id)}`,
            type: 'Website',
          },
        ]
      : [],
    extension: {
      id: event.id,
      slug: event.slug,
      location: text(event.location),
      country: event.countryId,
      timezone: event.timezone,
      discipline: event.discipline,
      eventFormat: event.eventFormat,
      dataSource: event.dataSource,
      defaultStartMode: event.defaultStartMode,
      timingPrecision: event.timingPrecision,
      ranking: event.ranking,
      coefRanking: event.coefRanking,
      resultsOfficialAt: event.resultsOfficialAt?.toISOString(),
    },
  };
}

function header(snapshot: Snapshot, now: Date): IofExportHeader {
  return {
    creator: OFEED_CREATOR,
    createTime: now,
    timeZone: snapshot.event.timezone,
    timeFractionDigits: FRACTION_DIGITS[snapshot.event.timingPrecision] ?? 0,
    event: eventOf(snapshot),
  };
}

function simpleCourse(course: {
  id: number;
  externalId: string | null;
  name: string;
  courseFamily: string | null;
  length: number | null;
  climb: number | null;
  controlsCount: number | null;
}): IofSimpleCourse {
  return {
    id: { value: String(course.id), type: OFEED_ID_TYPE },
    name: course.name,
    courseFamily: text(course.courseFamily),
    length: course.length,
    climb: course.climb,
    numberOfControls: course.controlsCount,
  };
}

function classesOf(snapshot: Snapshot): IofExportClass[] {
  const link = linkIndex(snapshot);
  const currency = text(snapshot.event.currency?.iso4217Alpha3);
  const latePercent = decimal(snapshot.event.lateEntryFeePercent);
  return snapshot.classes.map((value) => {
    const fee = decimal(value.fee);
    const lateFee =
      fee !== null && latePercent && !value.lateEntryFeeDisabled
        ? Math.round(fee * (1 + latePercent / 100) * 100) / 100
        : null;
    const mainCourse: IofSimpleCourse | null = value.course
      ? simpleCourse(value.course)
      : value.length !== null || value.climb !== null || value.controlsCount !== null
      ? { length: value.length, climb: value.climb, numberOfControls: value.controlsCount }
      : null;
    const variants = value.courseVariants
      .map((variant) => variant.course)
      .filter((course) => course.id !== value.courseId)
      .map(simpleCourse);
    return {
      key: String(value.id),
      id: link('CLASS', value.id) ??
        sourceId(snapshot, value.externalId) ?? {
          value: String(value.id),
          type: OFEED_ID_TYPE,
        },
      name: value.name,
      sex: value.sex,
      minAge: value.minAge,
      maxAge: value.maxAge,
      minTeamMembers: value.minTeamMembers,
      maxTeamMembers: value.maxTeamMembers,
      maxNumberOfCompetitors: value.maxNumberOfCompetitors,
      resultListMode: value.resultListMode,
      status: CLASS_STATUSES[value.status] ?? null,
      fees: [
        ...(fee !== null
          ? [{ name: value.name, amount: fee, currency, type: 'Normal' as const }]
          : []),
        ...(lateFee !== null && lateFee !== fee
          ? [{ name: value.name, amount: lateFee, currency, type: 'Late' as const }]
          : []),
      ],
      courses: [...(mainCourse ? [mainCourse] : []), ...variants],
      startName: text(value.startName),
      startMode: value.startMode,
      startWindow: { from: value.startWindowFrom, to: value.startWindowTo },
      extension: {
        id: String(value.id),
        status: value.status,
        awardedPlaces: value.awardedPlaces,
        lateEntryFeeDisabled: value.lateEntryFeeDisabled || undefined,
      },
    };
  });
}

function competitorsOf(snapshot: Snapshot): IofExportCompetitor[] {
  const link = linkIndex(snapshot);
  const registrationType = normalizeCountryAlpha3(snapshot.event.countryId) ?? 'CZE';
  const entryItems = new Map<number, Snapshot['entryItems'][number]>();
  for (const item of snapshot.entryItems) {
    // Newest first: keep the latest entry of each competitor.
    if (item.competitorId !== null && !entryItems.has(item.competitorId))
      entryItems.set(item.competitorId, item);
  }
  const courseCodes = new Map<number, string[]>();
  for (const value of snapshot.classes) {
    const codes = (value.course?.courseControls ?? [])
      .filter((control) => !control.type || control.type === 'CONTROL')
      .map((control) => control.controlCode);
    courseCodes.set(value.id, codes);
  }
  return snapshot.competitors.map((competitor) => {
    const registration = text(competitor.registration)?.toUpperCase() ?? null;
    const entryItem = entryItems.get(competitor.id);
    const ids: IofIdValue[] = [
      ...(registration && REGISTRATION_PATTERN.test(registration)
        ? [{ value: registration, type: registrationType }]
        : []),
      ...(snapshot.event.dataSource !== 'ORIS' && sourceId(snapshot, competitor.externalId)
        ? [sourceId(snapshot, competitor.externalId)!]
        : []),
      { value: String(competitor.id), type: OFEED_ID_TYPE },
    ];
    const splits = orderSplitsByCourse(
      competitor.splits.map((split) => ({
        controlCode: String(split.controlCode),
        time: split.time,
      })),
      courseCodes.get(competitor.classId) ?? [],
    );
    const nationality = text(competitor.nationality)?.toUpperCase() ?? null;
    return {
      key: String(competitor.id),
      classKey: String(competitor.classId),
      entryId:
        link('COMPETITOR', competitor.id) ??
        (entryItem ? { value: String(entryItem.id), type: OFEED_ID_TYPE } : null),
      person: {
        ids,
        family: competitor.lastname,
        given: competitor.firstname,
        nationality: nationality && /^[A-Z]{3}$/.test(nationality) ? nationality : null,
      },
      organisation: organisationOf(snapshot, competitor.organisation),
      bibNumber: competitor.bibNumber,
      startTime: competitor.startTime,
      finishTime: competitor.finishTime,
      timeSeconds: competitor.time,
      status: competitor.status as IofResultStatus,
      card: competitor.card,
      splits: splits.map((split) => ({ controlCode: split.controlCode, timeSeconds: split.time })),
      team:
        competitor.teamId !== null ? { key: String(competitor.teamId), leg: competitor.leg } : null,
      entryTime: entryItem?.createdAt ?? null,
      extension: {
        id: String(competitor.id),
        license: text(competitor.license),
        rankingPoints: competitor.rankingPoints,
        lateStart: competitor.lateStart || undefined,
      },
    };
  });
}

function teamsOf(snapshot: Snapshot): IofExportTeam[] {
  return snapshot.teams.map((team) => ({
    key: String(team.id),
    classKey: String(team.classId),
    entryId: sourceId(snapshot, team.externalId) ?? { value: String(team.id), type: OFEED_ID_TYPE },
    name: team.name,
    organisation: organisationOf(snapshot, team.organisation),
    bibNumber: team.bibNumber,
    extension: { id: String(team.id) },
  }));
}

function courseDataOf(snapshot: Snapshot) {
  const competitorsPerClass = new Map<number, number>();
  for (const competitor of snapshot.competitors) {
    competitorsPerClass.set(
      competitor.classId,
      (competitorsPerClass.get(competitor.classId) ?? 0) + 1,
    );
  }
  const link = linkIndex(snapshot);
  const controls: IofExportControl[] = snapshot.controls.map((control) => ({
    code: control.code,
    type: CONTROL_TYPES[control.type] ?? null,
    name: text(control.name),
    position:
      control.latitude !== null && control.longitude !== null
        ? { lat: control.latitude, lng: control.longitude, alt: control.altitude }
        : null,
    mapPosition:
      control.mapX !== null && control.mapY !== null
        ? { x: control.mapX, y: control.mapY, unit: mapUnit(control.mapUnit) }
        : null,
    extension: { radio: control.radio || undefined, description: text(control.description) },
  }));
  const courses: IofExportCourse[] = snapshot.courses.map((course) => ({
    id: { value: String(course.id), type: OFEED_ID_TYPE },
    name: course.name,
    courseFamily: text(course.courseFamily),
    length: course.length,
    climb: course.climb,
    mapId: course.mapId,
    controls: course.courseControls.map((control) => ({
      controlCode: control.controlCode,
      type: control.type ? CONTROL_TYPES[control.type] ?? null : null,
      mapText: text(control.mapText),
      mapTextPosition:
        control.mapTextX !== null && control.mapTextY !== null
          ? { x: control.mapTextX, y: control.mapTextY, unit: mapUnit(control.mapTextUnit) }
          : null,
      legLength: control.legLength,
      score: control.score,
      randomOrder: control.randomOrder,
      specialInstruction: SPECIAL_INSTRUCTIONS[control.specialInstruction] ?? null,
      tapedRouteLength: control.tapedRouteLength,
    })),
    extension: { externalId: text(course.externalId), importSource: text(course.importSource) },
  }));
  const classAssignments = snapshot.classes.flatMap((value) => {
    const assigned = [
      ...(value.course ? [value.course] : []),
      ...value.courseVariants
        .map((variant) => variant.course)
        .filter((course) => course.id !== value.courseId),
    ];
    const classId = link('CLASS', value.id) ??
      sourceId(snapshot, value.externalId) ?? {
        value: String(value.id),
        type: OFEED_ID_TYPE,
      };
    return assigned.map((course) => ({
      classId,
      className: value.name,
      courseName: course.name,
      courseFamily: text(course.courseFamily),
      numberOfCompetitors: assigned.length === 1 ? competitorsPerClass.get(value.id) ?? 0 : null,
    }));
  });
  const maps = snapshot.maps.flatMap((map) =>
    map.scale !== null &&
    map.mapTopLeftX !== null &&
    map.mapTopLeftY !== null &&
    map.mapBottomRightX !== null &&
    map.mapBottomRightY !== null
      ? [
          {
            id: map.id,
            scale: map.scale,
            topLeft: { x: map.mapTopLeftX, y: map.mapTopLeftY, unit: mapUnit(map.mapPositionUnit) },
            bottomRight: {
              x: map.mapBottomRightX,
              y: map.mapBottomRightY,
              unit: mapUnit(map.mapPositionUnit),
            },
            extension: { externalId: text(map.externalId) },
          },
        ]
      : [],
  );
  return { maps, controls, courses, classAssignments };
}

export function buildIofExportDocument(document: IofExportDocument, snapshot: Snapshot, now: Date) {
  const base = header(snapshot, now);
  switch (document) {
    case 'start-list':
      return buildIofStartList({
        ...base,
        classes: classesOf(snapshot),
        competitors: competitorsOf(snapshot),
        teams: teamsOf(snapshot),
      });
    case 'result-list':
      return buildIofResultList({
        ...base,
        classes: classesOf(snapshot),
        competitors: competitorsOf(snapshot),
        teams: teamsOf(snapshot),
      });
    case 'entry-list':
      return buildIofEntryList({
        ...base,
        classes: classesOf(snapshot),
        competitors: competitorsOf(snapshot),
      });
    case 'course-data':
      return buildIofCourseData({ ...base, ...courseDataOf(snapshot) });
  }
}

export function iofExportFilename(
  event: { id: string; slug: string | null },
  document: IofExportDocument,
) {
  const base =
    (event.slug ?? event.id).replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'event';
  return `${base}-${document}.xml`;
}

export interface IofExportFile {
  filename: string;
  /** UTF-8 XML in chunks of a few tens of kilobytes. */
  chunks: Iterable<string>;
}

/**
 * Loads the event data and returns the document as a chunk iterator. Access
 * is checked first; personal data are only read for permitted staff and are
 * not stored.
 */
export async function exportIofDocument(
  db: AppPrismaClient,
  auth: AuthzAuthContext | null | undefined,
  eventId: string,
  document: IofExportDocument,
  now: Date = new Date(),
): Promise<IofExportFile> {
  await requireEventPermission(db, auth, eventId, IOF_EXPORT_PERMISSIONS[document]);
  const snapshot = await loadIofExportSnapshot(db, eventId);
  if (!snapshot) throw new NotFoundError('Event not found');
  const root = buildIofExportDocument(document, snapshot, now);
  return {
    filename: iofExportFilename(snapshot.event, document),
    chunks: bufferXmlChunks(serializeXmlDocument(root)),
  };
}

export type { Snapshot as IofExportSnapshot };
