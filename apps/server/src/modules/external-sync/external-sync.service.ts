import { assertDataChannel, requireDataChannel } from '../event/data-source.guard.js';
import { createHash } from 'node:crypto';

import {
  matchUnlinkedRecords,
  planExternalSync,
  type ConflictResolution,
  type FieldRecord,
  type FieldValue,
  type LocalSyncRecord,
  type RecordMatchMethod,
  type SyncMode,
  type SyncPlan,
} from '@repo/event-core';
import {
  externalSyncApplyBodySchema,
  externalSyncPreviewBodySchema,
  type ExternalSyncApplyBody,
} from '@repo/shared';
import { z } from 'zod';

import type { AppPrismaClient } from '../../db/prisma-client.js';
import { ConflictError, ValidationError } from '../../exceptions/index.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { ProtocolType, Sex } from '../../generated/prisma/enums.js';
import type { AuthzAuthContext } from '../../utils/authz.js';
import logger from '../../utils/logger.js';
import { parseIofDateTime } from '../../utils/time.js';
import { createCompetitorProtocolEntries } from '../competitor/competitor-change.service.js';
import { upsertOrganisation } from '../event/organisation.helpers.js';
import { requireEventPermission } from '../organizer/access.service.js';
import { ensureClubsSynchronized } from '../registration/registration.service.js';
import {
  fetchOrisEventSnapshot,
  type OrisCompetitorRecord,
  type OrisEventSnapshot,
} from './oris.provider.js';

export const EVENT_SYNC_FIELDS = [
  'name',
  'organizer',
  'location',
  'latitude',
  'longitude',
  'ranking',
  'coefRanking',
  'startsAt',
] as const;
export const CLASS_SYNC_FIELDS = [
  'name',
  'length',
  'climb',
  'controlsCount',
  'fee',
  'minAge',
  'maxAge',
  'sex',
] as const;
export const COMPETITOR_SYNC_FIELDS = [
  'firstname',
  'lastname',
  'registration',
  'card',
  'classExternalId',
  'license',
  'nationality',
  'club',
] as const;
type CompetitorField = (typeof COMPETITOR_SYNC_FIELDS)[number];

const FIELD_PROTOCOL: Partial<Record<CompetitorField, ProtocolType>> = {
  firstname: 'firstname_change',
  lastname: 'lastname_change',
  registration: 'registration_change',
  card: 'si_card_change',
  classExternalId: 'class_change',
  license: 'license_change',
  nationality: 'nationality_change',
  club: 'organisation_change',
};

/** Result statuses that mean the competitor has no result or decision. */
const NO_RESULT_STATUSES = new Set(['Inactive', 'Active', 'DidNotEnter']);

type Tx = Prisma.TransactionClient | AppPrismaClient;

export interface ClassLinkPlan {
  externalId: string;
  name: string;
  classId: number | null;
  /** How the class was matched; null when the synchronization creates it. */
  matchedBy: 'LINK' | 'EXTERNAL_ID' | 'NAME' | null;
}

export type BlockedRecord =
  | { externalId: string; reason: 'CLASS_NOT_FOUND'; classExternalId: string }
  /** Several OFeed competitors could be this ORIS entry; nothing is created. */
  | { externalId: string; reason: 'AMBIGUOUS_MATCH'; candidates: number };

/** An ORIS entry linked for the first time to a competitor already in OFeed. */
export interface CompetitorMatchPlan {
  externalId: string;
  competitorId: number;
  matchedBy: RecordMatchMethod;
}

export interface ClubInfo {
  abbr: string;
  name: string;
}

export interface ExternalSyncPreview {
  provider: 'ORIS';
  mode: SyncMode;
  planHash: string;
  /** Event details; localId is the OFeed event id. */
  eventPlan: SyncPlan<string>;
  /** Classes are created and updated, never archived. */
  classPlan: SyncPlan<number>;
  classes: ClassLinkPlan[];
  /** Competitors. */
  plan: SyncPlan<number>;
  /**
   * ORIS entries without a link that match an existing OFeed competitor; the
   * plan updates those competitors instead of creating duplicates.
   */
  matched: CompetitorMatchPlan[];
  blocked: BlockedRecord[];
  /** Display labels for competitors, keyed by external id. */
  labels: Record<string, { name: string; registration: string }>;
  /** Club names by abbreviation for the preview and apply. */
  clubs: Record<string, string>;
}

export class SyncPlanChangedError extends ConflictError {
  constructor(readonly preview: ExternalSyncPreview) {
    super('The provider data or local data changed since the preview.', 'PLAN_CHANGED');
  }
}

function parseBody<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw new ValidationError(
    result.error.issues
      .map((issue) => `${issue.path.map(String).join('.') || 'body'}: ${issue.message}`)
      .join('; '),
  );
}

async function loadOrisEvent(db: Tx, eventId: string) {
  const event = await db.event.findUnique({
    where: { id: eventId },
    select: { id: true, externalSource: true, externalEventId: true, dataSource: true },
  });
  if (!event?.externalEventId || event.externalSource !== 'ORIS') {
    throw new ValidationError('The event is not linked to an ORIS event.');
  }
  // ADR 0022: e.g. QuickEvent events take ORIS entries through QuickEvent.
  assertDataChannel(event.dataSource, 'ORIS_SYNC', 'USER');
  return event.externalEventId.trim();
}

function normalizeName(value: string) {
  return value.trim().toLocaleLowerCase('cs');
}

/**
 * A record linked for the first time has no baseline. An all-empty baseline
 * lets ORIS fill empty local fields while real disagreements stay conflicts.
 */
function baselineOrEmpty(
  baseline: unknown,
  fields: readonly string[],
  defaults: FieldRecord = {},
): FieldRecord {
  if (baseline && typeof baseline === 'object' && !Array.isArray(baseline)) {
    return baseline as FieldRecord;
  }
  return Object.fromEntries(fields.map((field) => [field, defaults[field] ?? null]));
}

/** Column defaults count as "not set" when a record is linked the first time. */
const EVENT_DEFAULTS: FieldRecord = { ranking: false };
const CLASS_DEFAULTS: FieldRecord = { sex: 'B' };

/** Modes for records that are never archived (event, classes). */
function withoutArchive(mode: SyncMode): SyncMode {
  return mode === 'CREATE_ONLY' || mode === 'CREATE_AND_ARCHIVE'
    ? 'CREATE_ONLY'
    : 'CREATE_AND_UPDATE';
}

function resolutionsFor(
  resolutions: ExternalSyncApplyBody['resolutions'],
  entity: 'EVENT' | 'CLASS' | 'COMPETITOR',
): ConflictResolution[] {
  return resolutions
    .filter((resolution) => resolution.entity === entity)
    .map(({ externalId, field, choose }) => ({ externalId, field, choose }));
}

function decimalToNumber(value: Prisma.Decimal | null): number | null {
  return value === null ? null : value.toNumber();
}

// ─── Event ──────────────────────────────────────────────────────────────────

async function planEvent(
  db: Tx,
  eventId: string,
  snapshot: OrisEventSnapshot,
  mode: SyncMode,
  resolutions: ConflictResolution[],
) {
  const [event, link] = await Promise.all([
    db.event.findUniqueOrThrow({
      where: { id: eventId },
      select: {
        name: true,
        organizer: true,
        location: true,
        latitude: true,
        longitude: true,
        ranking: true,
        coefRanking: true,
        date: true,
        timezone: true,
      },
    }),
    db.externalRecordLink.findUnique({
      where: {
        eventId_provider_entityType_externalId: {
          eventId,
          provider: 'ORIS',
          entityType: 'EVENT',
          externalId: snapshot.event.externalId,
        },
      },
      select: { baseline: true },
    }),
  ]);
  const incoming = snapshot.event;
  const time = incoming.startTime
    ? incoming.startTime.length === 5 || incoming.startTime.length === 4
      ? `${incoming.startTime.padStart(5, '0')}:00`
      : incoming.startTime.padStart(8, '0')
    : '00:00:00';
  const startsAt = incoming.date
    ? parseIofDateTime(`${incoming.date}T${time}`, event.timezone)?.toISOString() ?? null
    : null;
  return planExternalSync<string>({
    mode: withoutArchive(mode),
    fields: EVENT_SYNC_FIELDS,
    incoming: [
      {
        externalId: incoming.externalId,
        fields: {
          name: incoming.name,
          organizer: incoming.organizer,
          location: incoming.location,
          latitude: incoming.latitude,
          longitude: incoming.longitude,
          ranking: incoming.ranking,
          coefRanking: incoming.coefRanking,
          startsAt,
        },
      },
    ],
    local: [
      {
        localId: eventId,
        externalId: incoming.externalId,
        fields: {
          name: event.name,
          organizer: event.organizer,
          location: event.location,
          latitude: event.latitude,
          longitude: event.longitude,
          ranking: event.ranking,
          coefRanking: event.coefRanking,
          startsAt: event.date.toISOString(),
        },
        baseline: baselineOrEmpty(link?.baseline, EVENT_SYNC_FIELDS, EVENT_DEFAULTS),
        archived: false,
        protections: [],
      },
    ],
    responseComplete: true,
    resolutions,
  });
}

// ─── Classes ────────────────────────────────────────────────────────────────

async function matchClasses(db: Tx, eventId: string, snapshot: OrisEventSnapshot) {
  const [classes, links] = await Promise.all([
    db.class.findMany({
      where: { eventId },
      select: {
        id: true,
        name: true,
        externalId: true,
        length: true,
        climb: true,
        controlsCount: true,
        fee: true,
        minAge: true,
        maxAge: true,
        sex: true,
      },
    }),
    db.externalRecordLink.findMany({
      where: { eventId, provider: 'ORIS', entityType: 'CLASS' },
      select: { externalId: true, localId: true, baseline: true },
    }),
  ]);
  const byId = new Map(classes.map((item) => [item.id, item]));
  const linkByExternal = new Map(links.map((link) => [link.externalId, link]));
  const takenLocal = new Set(links.map((link) => Number(link.localId)));
  const matches: ClassLinkPlan[] = snapshot.classes.map((orisClass) => {
    const base = { externalId: orisClass.externalId, name: orisClass.fields.name };
    const linkedId = Number(linkByExternal.get(orisClass.externalId)?.localId);
    if (byId.has(linkedId)) return { ...base, classId: linkedId, matchedBy: 'LINK' as const };
    const free = classes.filter((item) => !takenLocal.has(item.id));
    const byExternal = free.filter((item) => item.externalId === orisClass.externalId);
    const byName = free.filter(
      (item) => normalizeName(item.name) === normalizeName(orisClass.fields.name),
    );
    const match =
      byExternal.length === 1
        ? { item: byExternal[0]!, matchedBy: 'EXTERNAL_ID' as const }
        : byName.length === 1
        ? { item: byName[0]!, matchedBy: 'NAME' as const }
        : null;
    if (!match) return { ...base, classId: null, matchedBy: null };
    takenLocal.add(match.item.id);
    return { ...base, classId: match.item.id, matchedBy: match.matchedBy };
  });
  const local: LocalSyncRecord<number>[] = matches
    .filter((item) => item.classId !== null)
    .map((item) => {
      const row = byId.get(item.classId as number)!;
      return {
        localId: row.id,
        externalId: item.externalId,
        fields: {
          name: row.name,
          length: row.length,
          climb: row.climb,
          controlsCount: row.controlsCount,
          fee: decimalToNumber(row.fee),
          minAge: row.minAge,
          maxAge: row.maxAge,
          sex: row.sex,
        },
        baseline: baselineOrEmpty(
          linkByExternal.get(item.externalId)?.baseline,
          CLASS_SYNC_FIELDS,
          CLASS_DEFAULTS,
        ),
        archived: false,
        protections: [],
      };
    });
  const usedExternalIds = new Set(
    classes.map((item) => item.externalId).filter((id): id is string => id !== null),
  );
  return { matches, local, usedExternalIds };
}

// ─── Competitors ────────────────────────────────────────────────────────────

async function loadClubDirectory(
  db: Tx,
  competitors: readonly OrisCompetitorRecord[],
): Promise<Map<string, ClubInfo>> {
  const ids = [
    ...new Set(competitors.map((item) => item.clubExternalId).filter((id) => id !== null)),
  ] as string[];
  if (ids.length === 0) return new Map();
  const clubs = await db.club.findMany({
    where: { source: 'ORIS', externalId: { in: ids } },
    select: { externalId: true, abbr: true, name: true },
  });
  return new Map(clubs.map((club) => [club.externalId, { abbr: club.abbr, name: club.name }]));
}

/** Club abbreviation: ORIS club directory first, else the RegNo prefix. */
function clubOf(record: OrisCompetitorRecord, directory: Map<string, ClubInfo>): ClubInfo | null {
  const fromDirectory = record.clubExternalId ? directory.get(record.clubExternalId) : undefined;
  if (fromDirectory) return fromDirectory;
  const prefix = /^([A-Z]{3})\d/.exec(record.fields.registration)?.[1];
  return prefix ? { abbr: prefix, name: prefix } : null;
}

/**
 * ORIS entries without a live link matched to OFeed competitors that no ORIS
 * entry is linked to (registration number, else name within the class).
 */
async function matchCompetitors(
  db: Tx,
  eventId: string,
  competitors: readonly OrisCompetitorRecord[],
  externalToClassId: Map<string, number>,
) {
  const [links, local] = await Promise.all([
    db.externalRecordLink.findMany({
      where: { eventId, provider: 'ORIS', entityType: 'COMPETITOR' },
      select: { externalId: true, localId: true },
    }),
    db.competitor.findMany({
      where: { class: { eventId } },
      select: { id: true, classId: true, firstname: true, lastname: true, registration: true },
      orderBy: { id: 'asc' },
    }),
  ]);
  const existing = new Set(local.map((competitor) => competitor.id));
  // A link to a deleted competitor does not count: the entry is unlinked.
  const live = links.filter((link) => existing.has(Number(link.localId)));
  const linkedExternal = new Set(live.map((link) => link.externalId));
  const linkedLocal = new Set(live.map((link) => Number(link.localId)));
  const result = matchUnlinkedRecords<number>(
    competitors
      .filter((record) => !linkedExternal.has(record.externalId))
      .map((record) => {
        const classId = externalToClassId.get(record.fields.classExternalId);
        return {
          externalId: record.externalId,
          registration: record.fields.registration,
          firstname: record.fields.firstname,
          lastname: record.fields.lastname,
          scope: classId === undefined ? null : String(classId),
        };
      }),
    local
      .filter((competitor) => !linkedLocal.has(competitor.id))
      .map((competitor) => ({
        localId: competitor.id,
        registration: competitor.registration,
        firstname: competitor.firstname,
        lastname: competitor.lastname,
        scope: String(competitor.classId),
      })),
  );
  return {
    matched: result.matches.map(
      (match): CompetitorMatchPlan => ({
        externalId: match.externalId,
        competitorId: match.localId,
        matchedBy: match.matchedBy,
      }),
    ),
    ambiguous: result.ambiguous,
  };
}

async function loadLocalCompetitors(
  db: Tx,
  eventId: string,
  classIdToExternal: Map<number, string>,
  matched: readonly CompetitorMatchPlan[],
): Promise<LocalSyncRecord<number>[]> {
  const stored = await db.externalRecordLink.findMany({
    where: { eventId, provider: 'ORIS', entityType: 'COMPETITOR' },
    select: { externalId: true, localId: true, baseline: true, archivedAt: true },
  });
  const matchedExternal = new Set(matched.map((match) => match.externalId));
  const links = [
    // A stale link of a matched entry points to a deleted competitor.
    ...stored.filter((link) => !matchedExternal.has(link.externalId)),
    // First link: no baseline, so equal values stay and differences conflict.
    ...matched.map((match) => ({
      externalId: match.externalId,
      localId: String(match.competitorId),
      baseline: null,
      archivedAt: null,
    })),
  ];
  if (links.length === 0) return [];
  const ids = links.map((link) => Number(link.localId));
  const [competitors, readouts, decisions, punches, paidItems] = await Promise.all([
    db.competitor.findMany({
      where: { id: { in: ids }, class: { eventId } },
      select: {
        id: true,
        classId: true,
        firstname: true,
        lastname: true,
        registration: true,
        card: true,
        license: true,
        nationality: true,
        organisation: { select: { shortName: true } },
        startTime: true,
        status: true,
      },
    }),
    db.cardReadout.groupBy({
      by: ['competitorId'],
      where: { eventId, competitorId: { in: ids } },
      _count: { _all: true },
    }),
    db.resultDecision.groupBy({
      by: ['competitorId'],
      where: { eventId, competitorId: { in: ids } },
      _count: { _all: true },
    }),
    db.punch.groupBy({
      by: ['competitorId'],
      where: { eventId, competitorId: { in: ids } },
      _count: { _all: true },
    }),
    db.entryItem.findMany({
      where: {
        competitorId: { in: ids },
        entry: { eventId, OR: [{ paid: true }, { payments: { some: {} } }] },
      },
      select: { competitorId: true },
    }),
  ]);
  const has = (rows: { competitorId: number | null }[]) =>
    new Set(rows.map((row) => row.competitorId).filter((id): id is number => id !== null));
  const withReadouts = has(readouts);
  const withDecisions = has(decisions);
  const withPunches = has(punches);
  const withPayments = has(paidItems);
  const byId = new Map(competitors.map((competitor) => [competitor.id, competitor]));

  const records: LocalSyncRecord<number>[] = [];
  for (const link of links) {
    const competitor = byId.get(Number(link.localId));
    // A link to a deleted competitor is ignored: the provider record is
    // planned as a create and the link is replaced on apply.
    if (!competitor) continue;
    const protections: string[] = [];
    if (withPayments.has(competitor.id)) protections.push('PAYMENTS');
    if (competitor.startTime) protections.push('START_TIME');
    if (withReadouts.has(competitor.id)) protections.push('READOUTS');
    if (withPunches.has(competitor.id)) protections.push('PUNCHES');
    if (withDecisions.has(competitor.id)) protections.push('RESULT_DECISIONS');
    if (!NO_RESULT_STATUSES.has(competitor.status)) protections.push('RESULT');
    records.push({
      localId: competitor.id,
      externalId: link.externalId,
      fields: {
        firstname: competitor.firstname,
        lastname: competitor.lastname,
        registration: competitor.registration,
        card: competitor.card,
        classExternalId: classIdToExternal.get(competitor.classId) ?? `local:${competitor.classId}`,
        license: competitor.license,
        nationality: competitor.nationality,
        club: competitor.organisation?.shortName ?? null,
      },
      // Links made before nationality/club were synchronized lack them;
      // treat a missing field as "never imported".
      baseline: {
        ...baselineOrEmpty(null, COMPETITOR_SYNC_FIELDS),
        ...baselineOrEmpty(link.baseline, COMPETITOR_SYNC_FIELDS),
      },
      archived: link.archivedAt !== null,
      protections,
    });
  }
  return records;
}

function hashPlan(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

async function buildPreview(
  db: Tx,
  eventId: string,
  snapshot: OrisEventSnapshot,
  mode: SyncMode,
  resolutions: ExternalSyncApplyBody['resolutions'],
): Promise<ExternalSyncPreview> {
  const eventPlan = await planEvent(
    db,
    eventId,
    snapshot,
    mode,
    resolutionsFor(resolutions, 'EVENT'),
  );

  const classMatch = await matchClasses(db, eventId, snapshot);
  const classPlan = planExternalSync<number>({
    mode: withoutArchive(mode),
    fields: CLASS_SYNC_FIELDS,
    incoming: snapshot.classes,
    local: classMatch.local,
    responseComplete: true,
    resolutions: resolutionsFor(resolutions, 'CLASS'),
  });
  // Every ORIS class exists locally after apply (matched or created).
  const knownClassExternalIds = new Set(snapshot.classes.map((item) => item.externalId));
  const classIdToExternal = new Map(
    classMatch.matches
      .filter((item) => item.classId !== null)
      .map((item) => [item.classId as number, item.externalId]),
  );

  const directory = await loadClubDirectory(db, snapshot.competitors);
  const clubs: Record<string, string> = {};
  const incomingCompetitors = snapshot.competitors.map((record) => {
    const club = clubOf(record, directory);
    if (club) clubs[club.abbr] = club.name;
    return {
      externalId: record.externalId,
      fields: { ...record.fields, club: club?.abbr ?? null },
    };
  });
  const externalToClassId = new Map(
    classMatch.matches
      .filter((item) => item.classId !== null)
      .map((item) => [item.externalId, item.classId as number]),
  );
  const competitorMatch = await matchCompetitors(
    db,
    eventId,
    snapshot.competitors,
    externalToClassId,
  );
  const matched = competitorMatch.matched;
  const local = await loadLocalCompetitors(db, eventId, classIdToExternal, matched);
  const plan = planExternalSync<number>({
    mode,
    fields: COMPETITOR_SYNC_FIELDS,
    incoming: incomingCompetitors,
    local,
    // Both ORIS reads validated completely; a failed read never gets here.
    responseComplete: true,
    resolutions: resolutionsFor(resolutions, 'COMPETITOR'),
  });

  const blocked: BlockedRecord[] = [];
  // Creating an entry several competitors could be would merge or duplicate
  // people; the organizer resolves it in OFeed first.
  const ambiguous = new Map(
    competitorMatch.ambiguous.map((item) => [item.externalId, item.candidates.length]),
  );
  plan.creates = plan.creates.filter((create) => {
    const candidates = ambiguous.get(create.externalId);
    if (candidates === undefined) return true;
    blocked.push({ externalId: create.externalId, reason: 'AMBIGUOUS_MATCH', candidates });
    return false;
  });
  const classResolvable = (externalId: string, target: FieldValue | undefined) => {
    if (typeof target === 'string' && knownClassExternalIds.has(target)) return true;
    blocked.push({ externalId, reason: 'CLASS_NOT_FOUND', classExternalId: String(target) });
    return false;
  };
  plan.creates = plan.creates.filter((create) =>
    classResolvable(create.externalId, create.fields.classExternalId),
  );
  plan.updates = plan.updates.filter((update) => {
    const classChange = update.changes.find((change) => change.field === 'classExternalId');
    return !classChange || classResolvable(update.externalId, classChange.to);
  });
  plan.summary = { ...plan.summary, create: plan.creates.length, update: plan.updates.length };

  const labels: ExternalSyncPreview['labels'] = {};
  for (const record of snapshot.competitors) {
    labels[record.externalId] = {
      name: `${record.fields.lastname} ${record.fields.firstname}`.trim(),
      registration: record.fields.registration,
    };
  }
  for (const record of local) {
    if (record.externalId && !labels[record.externalId]) {
      labels[record.externalId] = {
        name: `${record.fields.lastname ?? ''} ${record.fields.firstname ?? ''}`.trim(),
        registration: String(record.fields.registration ?? ''),
      };
    }
  }

  const classes = classMatch.matches;
  const planHash = hashPlan({ mode, eventPlan, classPlan, classes, plan, matched, blocked, clubs });
  return {
    provider: 'ORIS',
    mode,
    planHash,
    eventPlan,
    classPlan,
    classes,
    plan,
    matched,
    blocked,
    labels,
    clubs,
  };
}

export interface ExternalSyncDeps {
  fetchSnapshot?: (orisEventId: string) => Promise<OrisEventSnapshot>;
  /** Refreshes the ORIS club directory cache; failures are tolerated. */
  refreshClubs?: () => Promise<unknown>;
  now?: () => Date;
}

async function readSnapshot(db: Tx, eventId: string, deps: ExternalSyncDeps) {
  const orisEventId = await loadOrisEvent(db, eventId);
  const [snapshot] = await Promise.all([
    (deps.fetchSnapshot ?? fetchOrisEventSnapshot)(orisEventId),
    (deps.refreshClubs ?? (() => ensureClubsSynchronized()))().catch((cause: unknown) => {
      // Club names fall back to the abbreviation; the sync itself proceeds.
      logger.warn('ORIS club directory refresh failed', {
        eventId,
        error: cause instanceof Error ? cause.message : String(cause),
      });
    }),
  ]);
  return snapshot;
}

/** Dry run: fetches ORIS and returns what a synchronization would do. */
export async function previewExternalSync(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
  body: unknown,
  deps: ExternalSyncDeps = {},
): Promise<ExternalSyncPreview> {
  const input = parseBody(externalSyncPreviewBodySchema, body);
  await requireEventPermission(db, auth, eventId, 'event.integrations.manage');
  const snapshot = await readSnapshot(db, eventId, deps);
  return buildPreview(db, eventId, snapshot, input.mode, input.resolutions);
}

export interface ExternalSyncApplySummary extends Record<string, number> {
  create: number;
  update: number;
  unchanged: number;
  conflict: number;
  archive: number;
  blockedArchive: number;
  skipped: number;
  blocked: number;
  eventUpdated: number;
  classCreate: number;
  classUpdate: number;
  classConflict: number;
}

export interface ExternalSyncApplyResult {
  runId: string;
  summary: ExternalSyncApplySummary;
  touchedCompetitorIds: number[];
}

// ─── Apply ──────────────────────────────────────────────────────────────────

type LinkEntity = 'EVENT' | 'CLASS' | 'COMPETITOR';

function linkKey(eventId: string, entityType: LinkEntity, externalId: string) {
  return {
    eventId_provider_entityType_externalId: {
      eventId,
      provider: 'ORIS' as const,
      entityType,
      externalId,
    },
  };
}

async function writeLink(
  tx: Prisma.TransactionClient,
  eventId: string,
  entityType: LinkEntity,
  externalId: string,
  localId: string,
  baseline: FieldRecord,
  now: Date,
) {
  await tx.externalRecordLink.upsert({
    where: linkKey(eventId, entityType, externalId),
    create: {
      eventId,
      provider: 'ORIS',
      entityType,
      externalId,
      localId,
      baseline,
      lastSyncedAt: now,
    },
    update: { localId, baseline, lastSyncedAt: now, archivedAt: null },
  });
}

/** Baselines per external id from updates and unchanged records. */
function baselines<Id>(plan: SyncPlan<Id>) {
  return new Map<string, FieldRecord>([
    ...plan.updates.map((item) => [item.externalId, item.baseline] as const),
    ...plan.unchanged.map((item) => [item.externalId, item.baseline] as const),
  ]);
}

function eventData(fields: Record<string, FieldValue>): Prisma.EventUpdateInput {
  const data: Prisma.EventUpdateInput = {};
  for (const [field, value] of Object.entries(fields)) {
    switch (field) {
      case 'name':
        if (typeof value === 'string' && value.trim()) data.name = value;
        break;
      case 'organizer':
      case 'location':
        data[field] = typeof value === 'string' ? value : null;
        break;
      case 'latitude':
      case 'longitude':
      case 'coefRanking':
        data[field] = typeof value === 'number' ? value : null;
        break;
      case 'ranking':
        data.ranking = value === true;
        break;
      case 'startsAt':
        if (typeof value === 'string') data.date = new Date(value);
        break;
    }
  }
  return data;
}

function classData(fields: Record<string, FieldValue>): Prisma.ClassUncheckedUpdateInput {
  const data: Prisma.ClassUncheckedUpdateInput = {};
  for (const [field, value] of Object.entries(fields)) {
    switch (field) {
      case 'name':
        if (typeof value === 'string' && value.trim()) data.name = value;
        break;
      case 'length':
      case 'climb':
      case 'controlsCount':
      case 'minAge':
      case 'maxAge':
        data[field] = typeof value === 'number' ? value : null;
        break;
      case 'fee':
        data.fee = typeof value === 'number' ? value : null;
        break;
      case 'sex':
        data.sex = (value === 'M' || value === 'F' ? value : 'B') as Sex;
        break;
    }
  }
  return data;
}

async function applyPreview(
  tx: Prisma.TransactionClient,
  eventId: string,
  actorId: number,
  preview: ExternalSyncPreview,
  usedClassExternalIds: Set<string>,
  now: Date,
): Promise<{ touched: number[] }> {
  // Event details.
  const eventBaselines = baselines(preview.eventPlan);
  for (const update of preview.eventPlan.updates) {
    const changes = Object.fromEntries(update.changes.map((change) => [change.field, change.to]));
    await tx.event.update({ where: { id: eventId }, data: eventData(changes) });
  }
  const orisEventId =
    preview.eventPlan.updates[0]?.externalId ??
    preview.eventPlan.unchanged[0]?.externalId ??
    preview.eventPlan.conflicts[0]?.externalId ??
    preview.eventPlan.skipped[0]?.externalId;
  if (orisEventId) {
    await writeLink(
      tx,
      eventId,
      'EVENT',
      orisEventId,
      eventId,
      eventBaselines.get(orisEventId) ?? baselineOrEmpty(null, EVENT_SYNC_FIELDS, EVENT_DEFAULTS),
      now,
    );
  }

  // Classes: create, update, then link every matched class.
  const externalToClassId = new Map(
    preview.classes
      .filter((item) => item.classId !== null)
      .map((item) => [item.externalId, item.classId as number]),
  );
  for (const create of preview.classPlan.creates) {
    const data = classData(create.fields);
    const created = await tx.class.create({
      data: {
        ...(data as Prisma.ClassUncheckedCreateInput),
        eventId,
        name: String(create.fields.name),
        // Keep the ORIS id visible to other imports unless another class uses it.
        externalId: usedClassExternalIds.has(create.externalId) ? null : create.externalId,
      },
      select: { id: true },
    });
    externalToClassId.set(create.externalId, created.id);
    await writeLink(
      tx,
      eventId,
      'CLASS',
      create.externalId,
      String(created.id),
      create.baseline,
      now,
    );
  }
  for (const update of preview.classPlan.updates) {
    const changes = Object.fromEntries(update.changes.map((change) => [change.field, change.to]));
    await tx.class.update({ where: { id: update.localId }, data: classData(changes) });
  }
  const classBaselines = baselines(preview.classPlan);
  for (const item of preview.classes) {
    if (item.classId === null) continue;
    await writeLink(
      tx,
      eventId,
      'CLASS',
      item.externalId,
      String(item.classId),
      classBaselines.get(item.externalId) ??
        baselineOrEmpty(null, CLASS_SYNC_FIELDS, CLASS_DEFAULTS),
      now,
    );
  }

  // Competitors.
  const touched: number[] = [];
  const linked = new Set<string>();
  const organisationIds = new Map<string, number | null>();
  const organisationFor = async (abbr: FieldValue | undefined): Promise<number | null> => {
    if (typeof abbr !== 'string' || abbr === '') return null;
    const cached = organisationIds.get(abbr);
    if (cached !== undefined) return cached;
    const existing = await tx.organisation.findFirst({
      where: { eventId, shortName: abbr },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    const id =
      existing?.id ??
      (await upsertOrganisation(
        { eventId, name: preview.clubs[abbr] ?? abbr, shortName: abbr },
        tx,
      ));
    organisationIds.set(abbr, id);
    return id;
  };
  const competitorData = async (
    fields: Record<string, FieldValue>,
  ): Promise<Prisma.CompetitorUncheckedUpdateInput> => {
    const data: Prisma.CompetitorUncheckedUpdateInput = {};
    for (const [field, value] of Object.entries(fields)) {
      switch (field as CompetitorField) {
        case 'firstname':
        case 'lastname':
        case 'registration':
          data[field as 'firstname'] = String(value ?? '');
          break;
        case 'card':
          data.card = typeof value === 'number' ? value : null;
          break;
        case 'license':
        case 'nationality':
          data[field as 'license'] = typeof value === 'string' ? value : null;
          break;
        case 'club':
          data.organisationId = await organisationFor(value);
          break;
        case 'classExternalId': {
          const classId = externalToClassId.get(String(value));
          if (classId === undefined)
            throw new ConflictError(`Unknown ORIS class ${String(value)}.`);
          data.classId = classId;
          break;
        }
      }
    }
    return data;
  };
  const protocol = (
    competitorId: number,
    changes: { type: ProtocolType; previousValue: string | null; newValue: string }[],
  ) =>
    createCompetitorProtocolEntries(tx, {
      eventId,
      competitorId,
      origin: 'IT',
      authorId: actorId,
      changes,
    });
  const describeValue = (field: string, value: unknown): string | null => {
    if (value === null || value === undefined) return null;
    return field === 'classExternalId' ? `ORIS:${String(value)}` : String(value);
  };

  for (const create of preview.plan.creates) {
    const data = await competitorData(create.fields);
    const competitor = await tx.competitor.create({
      data: {
        classId: data.classId as number,
        firstname: String(create.fields.firstname ?? ''),
        lastname: String(create.fields.lastname ?? ''),
        registration: String(create.fields.registration ?? ''),
        card: (data.card as number | null | undefined) ?? null,
        license: (data.license as string | null | undefined) ?? null,
        nationality: (data.nationality as string | null | undefined) ?? null,
        organisationId: (data.organisationId as number | null | undefined) ?? null,
      },
      select: { id: true },
    });
    await writeLink(
      tx,
      eventId,
      'COMPETITOR',
      create.externalId,
      String(competitor.id),
      create.baseline,
      now,
    );
    await protocol(competitor.id, [
      { type: 'competitor_create', previousValue: null, newValue: `ORIS:${create.externalId}` },
    ]);
    touched.push(competitor.id);
  }

  for (const update of preview.plan.updates) {
    const changes = Object.fromEntries(update.changes.map((change) => [change.field, change.to]));
    const data = await competitorData(changes);
    // Restore only a competitor still cancelled by the synchronization; a
    // status the race office set in the meantime is kept.
    const restore =
      update.restore &&
      (
        await tx.competitor.findUnique({
          where: { id: update.localId },
          select: { status: true },
        })
      )?.status === 'DidNotEnter';
    if (restore) data.status = 'Inactive';
    await tx.competitor.update({ where: { id: update.localId }, data });
    await writeLink(
      tx,
      eventId,
      'COMPETITOR',
      update.externalId,
      String(update.localId),
      update.baseline,
      now,
    );
    linked.add(update.externalId);
    await protocol(update.localId, [
      ...update.changes.flatMap((change) => {
        const type = FIELD_PROTOCOL[change.field as CompetitorField];
        return type
          ? [
              {
                type,
                previousValue: describeValue(change.field, change.from),
                newValue: describeValue(change.field, change.to) ?? '',
              },
            ]
          : [];
      }),
      ...(restore
        ? [
            {
              type: 'status_change' as ProtocolType,
              previousValue: 'DidNotEnter',
              newValue: 'Inactive',
            },
          ]
        : []),
    ]);
    touched.push(update.localId);
  }

  const firstLink = new Set(preview.matched.map((match) => match.externalId));
  for (const unchanged of preview.plan.unchanged) {
    if (!unchanged.baselineChanged && !firstLink.has(unchanged.externalId)) continue;
    await writeLink(
      tx,
      eventId,
      'COMPETITOR',
      unchanged.externalId,
      String(unchanged.localId),
      unchanged.baseline,
      now,
    );
    linked.add(unchanged.externalId);
  }
  // Matched competitors with open conflicts or skipped by the mode are linked
  // too, so the next synchronization does not match them again.
  for (const match of preview.matched) {
    if (linked.has(match.externalId)) continue;
    await writeLink(
      tx,
      eventId,
      'COMPETITOR',
      match.externalId,
      String(match.competitorId),
      baselineOrEmpty(null, COMPETITOR_SYNC_FIELDS),
      now,
    );
  }

  for (const archive of preview.plan.archives) {
    const previous = await tx.competitor.findUnique({
      where: { id: archive.localId },
      select: { status: true },
    });
    await tx.competitor.update({ where: { id: archive.localId }, data: { status: 'DidNotEnter' } });
    await tx.externalRecordLink.update({
      where: linkKey(eventId, 'COMPETITOR', archive.externalId),
      data: { archivedAt: now, lastSyncedAt: now },
    });
    await protocol(archive.localId, [
      {
        type: 'status_change',
        previousValue: previous?.status ?? null,
        newValue: 'DidNotEnter',
      },
    ]);
    touched.push(archive.localId);
  }
  return { touched };
}

/**
 * Applies a confirmed preview. ORIS is fetched again and the plan rebuilt in
 * one transaction under an event row lock; if it differs from the confirmed
 * one, nothing is written and the new preview is returned as PLAN_CHANGED.
 */
export async function applyExternalSync(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
  body: unknown,
  deps: ExternalSyncDeps = {},
): Promise<ExternalSyncApplyResult> {
  const input: ExternalSyncApplyBody = parseBody(externalSyncApplyBodySchema, body);
  const access = await requireEventPermission(db, auth, eventId, 'event.integrations.manage');
  const snapshot = await readSnapshot(db, eventId, deps);
  const now = (deps.now ?? (() => new Date()))();

  return db.$transaction(
    async (tx) => {
      // Serialize synchronizations of one event.
      await tx.$queryRaw`SELECT id FROM Event WHERE id = ${eventId} FOR UPDATE`;
      await requireDataChannel(tx, eventId, 'ORIS_SYNC', 'USER');
      const preview = await buildPreview(tx, eventId, snapshot, input.mode, input.resolutions);
      if (preview.planHash !== input.planHash) throw new SyncPlanChangedError(preview);
      const usedClassExternalIds = new Set(
        (
          await tx.class.findMany({
            where: { eventId, externalId: { not: null } },
            select: { externalId: true },
          })
        ).map((item) => item.externalId as string),
      );
      const { touched } = await applyPreview(
        tx,
        eventId,
        access.userId,
        preview,
        usedClassExternalIds,
        now,
      );
      const summary: ExternalSyncApplySummary = {
        ...preview.plan.summary,
        blocked: preview.blocked.length,
        eventUpdated: preview.eventPlan.updates.length,
        classCreate: preview.classPlan.summary.create,
        classUpdate: preview.classPlan.summary.update,
        classConflict: preview.classPlan.summary.conflict,
      };
      const run = await tx.externalSyncRun.create({
        data: {
          eventId,
          provider: 'ORIS',
          mode: input.mode,
          status: 'APPLIED',
          summary,
          planHash: preview.planHash,
          requestedById: access.userId,
          startedAt: now,
          finishedAt: new Date(),
        },
        select: { id: true },
      });
      return { runId: run.id, summary, touchedCompetitorIds: [...new Set(touched)] };
    },
    { timeout: 60_000, maxWait: 10_000 },
  );
}

export interface ExternalSyncRunView {
  id: string;
  provider: string;
  mode: string;
  status: string;
  summary: unknown;
  requestedById: number;
  startedAt: string;
  finishedAt: string | null;
}

/** Import history, newest first. */
export async function listExternalSyncRuns(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
): Promise<ExternalSyncRunView[]> {
  await requireEventPermission(db, auth, eventId, 'event.integrations.manage');
  const runs = await db.externalSyncRun.findMany({
    where: { eventId },
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    take: 50,
  });
  return runs.map((run) => ({
    id: run.id,
    provider: run.provider,
    mode: run.mode,
    status: run.status,
    summary: run.summary,
    requestedById: run.requestedById,
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
  }));
}
