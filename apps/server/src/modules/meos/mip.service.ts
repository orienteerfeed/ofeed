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
] as const;

const DEFAULT_MIP_BATCH_SIZE = 500;

const PROTOCOL_SELECT = {
  id: true,
  competitorId: true,
  type: true,
  newValue: true,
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

function competitorToMipEntry(competitor: MipCompetitorRow): MipEntry {
  const localId = parsePositiveInteger(competitor.externalId);
  const classId = parsePositiveInteger(competitor.class.externalId);

  return {
    id: competitor.id,
    localId,
    extId: localId === undefined ? (competitor.externalId ?? undefined) : undefined,
    classId,
    className: classId === undefined ? competitor.class.name : undefined,
    firstname: competitor.firstname,
    lastname: competitor.lastname,
    nationality: competitor.nationality,
    club: competitor.organisation?.name ?? null,
    card: competitor.card,
    bibNumber: competitor.bibNumber,
    rank: competitor.rankingPoints,
    note: competitor.note,
    status: competitor.status,
  };
}

function uniqueCompetitorIds(protocols: ProtocolCursorRow[]): number[] {
  return [...new Set(protocols.map((protocol) => protocol.competitorId))];
}

/** MeOS reads punch time as tenths of a second since local midnight. */
export function toMeosPunchTime(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((candidate) => candidate.type === type)?.value);
  const seconds = part('hour') * 3600 + part('minute') * 60 + part('second');
  return seconds * 10 + Math.floor(instant.getUTCMilliseconds() / 100);
}

/**
 * Radio punches to forward, in changelog order. The ledger row is read even when it was
 * superseded meanwhile: a MOP upload between the punch and the poll must not drop it.
 */
async function loadRadioPunches(eventId: string, protocols: ProtocolCursorRow[]) {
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

  const [event, rows] = await Promise.all([
    prisma.event.findUniqueOrThrow({ where: { id: eventId }, select: { timezone: true } }),
    prisma.punch.findMany({ where: { eventId, id: { in: punchIds } }, select: PUNCH_SELECT }),
  ]);
  const rowById = new Map(rows.map((row) => [row.id, row]));

  return punchIds.flatMap((punchId): MipPunch[] => {
    const row = rowById.get(punchId);
    if (!row) return [];
    const type = SPECIAL_PUNCH_TYPES[row.controlCode];
    return [
      {
        code: type ? 0 : row.controlCode,
        card: row.card,
        time: toMeosPunchTime(row.punchTime, event.timezone),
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

  // A punch alone must not push a competitor snapshot back into MeOS.
  const competitorIds = uniqueCompetitorIds(
    protocols.filter((protocol) => protocol.type !== 'punch_store'),
  );
  const competitors = await prisma.competitor.findMany({
    where: {
      id: { in: competitorIds },
      class: { eventId },
    },
    select: COMPETITOR_SELECT,
  });
  const competitorById = new Map(
    competitors.map((competitor) => [competitor.id, competitorToMipEntry(competitor)]),
  );

  const punches = await loadRadioPunches(eventId, protocols);

  return {
    firstId: protocols[0].id,
    lastId: protocols[protocols.length - 1].id,
    entries: competitorIds.flatMap((competitorId) => {
      const entry = competitorById.get(competitorId);
      return entry ? [entry] : [];
    }),
    punches,
  };
}
