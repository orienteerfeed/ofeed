import { parsePunchStorePayload } from '@repo/shared';

import type { Prisma } from '../../generated/prisma/client.js';
import { logger } from '../../lib/logging.js';
import prisma from '../../utils/context.js';

import type { MipDocument, MipEntry, MipPunch } from './mip.xml.js';

const SUPPORTED_MIP_PROTOCOL_TYPES = [
  'competitor_create',
  'class_change',
  'firstname_change',
  'lastname_change',
  'bibNumber_change',
  'nationality_change',
  'organisation_change',
  'short_name_change',
  'si_card_change',
  'status_change',
  'start_time_change',
  'note_change',
] as const;

const DEFAULT_MIP_BATCH_SIZE = 500;

const PROTOCOL_SELECT = {
  id: true,
  competitorId: true,
  type: true,
  previousValue: true,
  newValue: true,
  createdAt: true,
} as const;

const PUNCH_SELECT = {
  id: true,
  card: true,
  controlCode: true,
  punchTime: true,
} as const;

const SPECIAL_PUNCH_TYPES: Partial<Record<number, MipPunch['type']>> = {
  0: 'start',
  [-1]: 'finish',
  [-2]: 'check',
};

const COMPETITOR_SELECT = {
  id: true,
  externalId: true,
  firstname: true,
  lastname: true,
  nationality: true,
  card: true,
  bibNumber: true,
  rankingPoints: true,
  note: true,
  status: true,
  startTime: true,
  organisation: {
    select: { name: true },
  },
  class: {
    select: {
      externalId: true,
      name: true,
    },
  },
} as const;

type ProtocolCursorRow = Prisma.ProtocolGetPayload<{ select: typeof PROTOCOL_SELECT }>;
type MipCompetitorRow = Prisma.CompetitorGetPayload<{ select: typeof COMPETITOR_SELECT }>;

function parsePositiveInteger(value: string | null | undefined): number | undefined {
  if (!value || !/^\d+$/.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * MeOS keeps every field an entry omits. A competitor it already knows therefore gets only
 * what changed in OFeed, so older values are not written back over newer MeOS data.
 * Name and class are always required to identify the competitor.
 */
function competitorToMipEntry(
  competitor: MipCompetitorRow,
  changes: ProtocolCursorRow[],
  timeZone: string,
): MipEntry {
  const localId = parsePositiveInteger(competitor.externalId);
  const classId = parsePositiveInteger(competitor.class.externalId);
  const changed = new Set<string>(changes.map((change) => change.type));
  const full = localId === undefined || changed.has('competitor_create');
  const has = (...types: string[]) => full || types.some((type) => changed.has(type));

  const entry: MipEntry = {
    id: competitor.id,
    localId,
    extId: localId === undefined ? (competitor.externalId ?? undefined) : undefined,
    classId,
    className: classId === undefined ? competitor.class.name : undefined,
    firstname: competitor.firstname,
    lastname: competitor.lastname,
  };
  if (has('nationality_change')) entry.nationality = competitor.nationality;
  if (has('organisation_change', 'short_name_change')) {
    entry.club = competitor.organisation?.name ?? null;
  }
  if (has('si_card_change')) entry.card = competitor.card;
  if (has('bibNumber_change')) entry.bibNumber = competitor.bibNumber;
  if (full) entry.rank = competitor.rankingPoints;
  if (has('note_change')) {
    entry.note = changed.has('note_change') ? (competitor.note ?? '') : competitor.note;
  }
  if (has('start_time_change') && competitor.startTime) {
    entry.startTime = formatLocalTime(competitor.startTime, timeZone);
  }
  if (has('status_change')) {
    // Checking in does not set a MeOS status, but it has to clear an earlier DNS.
    const revokedDns =
      competitor.status === 'Active' &&
      changes.some((change) => change.previousValue === 'DidNotStart');
    const status = revokedDns ? 'Inactive' : competitor.status;
    // "Unknown" is sent only as an explicit reset, never as part of a new entry.
    if (status !== 'Inactive' || changed.has('status_change')) entry.status = status;
  }
  return entry;
}

/**
 * A check punch tells MeOS that the competitor passed the start, without touching their times.
 * MeOS rejects a punch with control code 0 and no type.
 */
function checkInPunch(
  competitor: MipCompetitorRow,
  changes: ProtocolCursorRow[],
  timeZone: string,
): MipPunch | undefined {
  if (competitor.status !== 'Active') return undefined;
  const checkIn = [...changes]
    .reverse()
    .find((change) => change.type === 'status_change' && change.newValue === 'Active');
  if (!checkIn) return undefined;

  const punch = {
    code: 0,
    type: 'check' as const,
    time: toMeosPunchTime(checkIn.createdAt, timeZone),
  };
  if (competitor.card) return { ...punch, card: competitor.card };
  if (competitor.bibNumber) return { ...punch, startNumber: competitor.bibNumber };
  return undefined;
}

function uniqueCompetitorIds(protocols: ProtocolCursorRow[]): number[] {
  return [...new Set(protocols.map((protocol) => protocol.competitorId))];
}

function formatLocalTime(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(instant);
}

/** MeOS reads punch time as tenths of a second since local midnight. */
export function toMeosPunchTime(instant: Date, timeZone: string): number {
  const [hours, minutes, seconds] = formatLocalTime(instant, timeZone).split(':').map(Number);
  return (
    (hours * 3600 + minutes * 60 + seconds) * 10 + Math.floor(instant.getUTCMilliseconds() / 100)
  );
}

/**
 * Radio punches to forward, in changelog order. The ledger row is read even when it was
 * superseded meanwhile: a MOP upload between the punch and the poll must not drop it.
 */
async function loadRadioPunches(eventId: string, protocols: ProtocolCursorRow[], timeZone: string) {
  const punchIds = protocols.flatMap((protocol) => {
    if (protocol.type !== 'punch_store') return [];
    const payload = parsePunchStorePayload(protocol.newValue);
    if (!payload) {
      logger.warn('MeOS MIP: unreadable punch_store value', { eventId, protocolId: protocol.id });
      return [];
    }
    return [payload.punchId];
  });
  if (punchIds.length === 0) return [];

  const rows = await prisma.punch.findMany({
    where: { eventId, id: { in: punchIds } },
    select: PUNCH_SELECT,
  });
  const rowById = new Map(rows.map((row) => [row.id, row]));

  return punchIds.flatMap((punchId): MipPunch[] => {
    const row = rowById.get(punchId);
    if (!row) return [];
    const type = SPECIAL_PUNCH_TYPES[row.controlCode];
    return [
      {
        code: type ? 0 : row.controlCode,
        card: row.card,
        time: toMeosPunchTime(row.punchTime, timeZone),
        ...(type ? { type } : {}),
      },
    ];
  });
}

export async function buildMipDocumentForEvent(
  eventId: string,
  lastId: number,
  batchSize = DEFAULT_MIP_BATCH_SIZE,
): Promise<MipDocument> {
  const protocols = await prisma.protocol.findMany({
    where: {
      eventId,
      id: { gt: lastId },
      // `IT` suppresses echoes of MeOS uploads. Radio punches also use `IT`, but only
      // punch ingestion writes `punch_store`, so they cannot be an echo.
      OR: [
        { origin: { not: 'IT' }, type: { in: [...SUPPORTED_MIP_PROTOCOL_TYPES] } },
        { origin: 'IT', type: 'punch_store' },
      ],
    },
    orderBy: { id: 'asc' },
    take: batchSize,
    select: PROTOCOL_SELECT,
  });

  if (protocols.length === 0) {
    return { lastId, entries: [] };
  }

  const { timezone } = await prisma.event.findUniqueOrThrow({
    where: { id: eventId },
    select: { timezone: true },
  });

  // A punch alone must not push a competitor snapshot back into MeOS.
  const competitorChanges = protocols.filter((protocol) => protocol.type !== 'punch_store');
  const competitorIds = uniqueCompetitorIds(competitorChanges);
  const competitors = await prisma.competitor.findMany({
    where: {
      id: { in: competitorIds },
      class: { eventId },
    },
    select: COMPETITOR_SELECT,
  });
  const competitorById = new Map(competitors.map((competitor) => [competitor.id, competitor]));

  const entries: MipEntry[] = [];
  const checkIns: MipPunch[] = [];
  for (const competitorId of competitorIds) {
    const competitor = competitorById.get(competitorId);
    if (!competitor) continue;
    const changes = competitorChanges.filter((change) => change.competitorId === competitorId);
    entries.push(competitorToMipEntry(competitor, changes, timezone));
    const checkIn = checkInPunch(competitor, changes, timezone);
    if (checkIn) checkIns.push(checkIn);
  }

  const radioPunches = await loadRadioPunches(eventId, protocols, timezone);

  return {
    firstId: protocols[0].id,
    lastId: protocols[protocols.length - 1].id,
    entries,
    punches: [...checkIns, ...radioPunches],
  };
}
