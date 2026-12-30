import { sessionWhere, assertRadioFence, type RadioScope } from '../yaroc/yaroc.session.js';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { Punch, PunchReceipt, ResultStatus } from '../../generated/prisma/client.js';
import { parsePunchStorePayload, resolveEffectiveStartMode } from '@repo/shared';
import { AuthzError, requireEventOwnerOrAdmin, type AuthzAuthContext } from '../../utils/authz.js';
import { requiresStartSlot } from '../class/class.capacity.js';
import { controlCodeOf, loadControlAliases, type ControlAliases } from '../course/control-codes.js';
import { detectCompetitorChanges } from '../competitor/competitor-change.helpers.js';
import { createCompetitorProtocolEntries } from '../competitor/competitor-change.service.js';
import {
  evaluateCardPunches,
  evaluatePunchesIn,
  loadReadoutContexts,
  EFFECTIVE_READOUT_STATUSES,
} from '../operations/readout-result.js';
import {
  deleteMatchingStartSlotVacancy,
  restoreStartSlotVacancy,
} from '../start-slot-vacancy/start-slot-vacancy.service.js';
import { elapsedSeconds, matchPunch } from './punch-matching.js';
import { punchBatchSchema, type PunchBatch, type PunchResult } from './punch.schema.js';
import {
  eventPunchTransaction,
  publishPunchChanges,
  type PunchTx,
  type PunchChanges,
} from './punch-write.js';

type Observation = Punch & { receipts: PunchReceipt[] };

export class PunchConflictError extends Error {}

/** Statuses of a race still in progress; any other status is a closed result. */
const SRR_APPLICABLE_STATUSES = new Set<ResultStatus>([
  'Inactive',
  'Active',
  'Finished',
  'NotCompeting',
]);

function preferredReceipt(punch: Observation): PunchReceipt {
  return punch.receipts.find((receipt) => receipt.source === 'READOUT') ?? punch.receipts[0];
}

function earliest(punches: Observation[], code: number, start?: Date | null) {
  const candidates = punches.filter(
    (punch) => punch.controlCode === code && (!start || punch.punchTime >= start),
  );
  candidates.sort(
    (a, b) =>
      Number(preferredReceipt(b).source === 'READOUT') -
        Number(preferredReceipt(a).source === 'READOUT') ||
      a.punchTime.getTime() - b.punchTime.getTime(),
  );
  return candidates[0];
}

/**
 * The `punch_store` entry is what the changes report shows and what MeOS MIP forwards. It is
 * written once per punch: when the punch is applied, or when a radio punch arrives for a closed
 * result and is therefore never applied.
 */
async function logPunches(
  tx: PunchTx,
  eventId: string,
  competitorId: number,
  punches: Observation[],
): Promise<void> {
  if (punches.length === 0) return;
  const entries = await tx.protocol.findMany({
    where: { eventId, competitorId, type: 'punch_store' },
    select: { newValue: true },
  });
  const logged = new Set(entries.map((entry) => parsePunchStorePayload(entry.newValue)?.punchId));
  for (const punch of punches) {
    if (logged.has(punch.id)) continue;
    const receipt = preferredReceipt(punch);
    await createCompetitorProtocolEntries(tx, {
      eventId,
      competitorId,
      authorId: receipt.authorId,
      origin: receipt.source === 'SRR' ? 'IT' : 'FINISH',
      changes: [
        {
          type: 'punch_store',
          previousValue: null,
          newValue: JSON.stringify({
            punchId: punch.id,
            card: punch.card,
            controlCode: punch.controlCode,
            punchTime: punch.punchTime.toISOString(),
            source: receipt.source,
          }),
        },
      ],
    });
  }
}

async function projectCompetitor(
  tx: PunchTx,
  eventId: string,
  competitorId: number,
  changes: PunchChanges,
  aliases: ControlAliases,
): Promise<void> {
  const competitor = await tx.competitor.findUniqueOrThrow({
    where: { id: competitorId },
    include: { class: { include: { event: { select: { defaultStartMode: true } } } } },
  });
  const observations = await tx.punch.findMany({
    where: { competitorId, superseded: false },
    include: { receipts: { orderBy: { id: 'asc' } } },
  });
  // A closed result (IOF XML/MOP import or readout) is only ever corrected by a
  // readout; late SRR observations stay in the ledger without being applied.
  const punches = SRR_APPLICABLE_STATUSES.has(competitor.status)
    ? observations
    : observations.filter((punch) => preferredReceipt(punch).source === 'READOUT');
  // Ignored for the result, but timing software still has to hear about them.
  await logPunches(
    tx,
    eventId,
    competitorId,
    observations.filter((punch) => !punches.includes(punch) && punch.appliedSource === null),
  );
  if (punches.length === 0) return;
  const startPunch = earliest(punches, 0);
  const startTime = startPunch?.punchTime ?? competitor.startTime;
  const finishPunch = earliest(punches, -1, startTime);
  const finishTime = finishPunch?.punchTime ?? competitor.finishTime;
  const time = finishTime ? elapsedSeconds(finishTime, startTime) : competitor.time;
  let status: ResultStatus = competitor.status;
  // Finish punches always record times, but the status follows only a new
  // finish observation: a card readout evaluates the run like a web readout
  // (course, ruleset, decisions; organiser statuses such as NotCompeting or
  // Disqualified are kept), a radio punch only marks the finish as awaiting readout.
  if (finishPunch && finishPunch.appliedSource !== preferredReceipt(finishPunch).source) {
    if (preferredReceipt(finishPunch).source === 'READOUT') {
      const evaluation = await evaluateCardPunches(tx, {
        eventId,
        competitorId,
        start: startPunch?.punchTime ?? null,
        finish: finishPunch.punchTime,
        punches,
      });
      if (evaluation) status = evaluation.status;
    } else if (['Inactive', 'Active', 'Finished'].includes(status)) {
      status = 'Finished';
    }
  }
  const data = { startTime, finishTime, time, status };
  const fieldChanges = detectCompetitorChanges(competitor, data);
  let changed = fieldChanges.length > 0;
  for (const punch of punches) {
    const receipt = preferredReceipt(punch);
    if (punch.controlCode > 0) {
      const splitTime = elapsedSeconds(punch.punchTime, startTime);
      // Splits carry the code of the control, whichever unit was punched.
      const controlCode = controlCodeOf(aliases, punch.controlCode);
      const split = punch.splitId
        ? await tx.split.findUnique({ where: { id: punch.splitId } })
        : null;
      if (!split) {
        // A legacy snapshot can already contain this observation without ledger metadata.
        const represented =
          splitTime === null
            ? null
            : await tx.split.findFirst({
                where: {
                  competitorId,
                  controlCode,
                  time: splitTime,
                  punch: null,
                },
                orderBy: { id: 'asc' },
              });
        const created =
          represented ??
          (await tx.split.create({
            data: { competitorId, controlCode, time: splitTime },
          }));
        await tx.punch.update({ where: { id: punch.id }, data: { splitId: created.id } });
        changed = true;
      } else if (split.time !== splitTime || split.controlCode !== controlCode) {
        await tx.split.update({
          where: { id: split.id },
          data: { controlCode, time: splitTime },
        });
        changed = true;
      }
    }
    if (punch.appliedSource !== receipt.source) {
      await tx.punch.update({ where: { id: punch.id }, data: { appliedSource: receipt.source } });
      if (punch.appliedSource === null) await logPunches(tx, eventId, competitorId, [punch]);
      changed = true;
    }
  }
  if (!changed) return;
  const effectiveStartMode = resolveEffectiveStartMode(
    competitor.class.startMode,
    competitor.class.event.defaultStartMode,
  );
  if (
    competitor.startTime?.getTime() !== startTime?.getTime() &&
    requiresStartSlot(effectiveStartMode)
  ) {
    await deleteMatchingStartSlotVacancy(tx, { classId: competitor.classId, startTime });
  }
  await tx.competitor.update({
    where: { id: competitorId },
    data: { ...data, updatedAt: new Date() },
  });
  if (
    competitor.startTime?.getTime() !== startTime?.getTime() &&
    competitor.startTime &&
    requiresStartSlot(effectiveStartMode)
  ) {
    await restoreStartSlotVacancy(tx, {
      classId: competitor.classId,
      startTime: competitor.startTime,
      bibNumber: competitor.bibNumber,
    });
  }
  // Attribute each field to the observation responsible for it.
  for (const change of fieldChanges) {
    const observation =
      change.type === 'start_time_change' ? startPunch : (finishPunch ?? startPunch);
    const receipt = preferredReceipt(observation ?? punches[0]);
    await createCompetitorProtocolEntries(tx, {
      eventId,
      competitorId,
      authorId: receipt.authorId,
      origin: receipt.source === 'SRR' ? 'IT' : 'FINISH',
      changes: [change],
    });
  }
  changes.set(competitorId, competitor.classId);
}

/** Called under the event lock, including after assignment/timing/import writes. */
export async function reconcileEventPunches(
  tx: PunchTx,
  eventId: string,
  changes: PunchChanges = new Map(),
  scope?: { cards: Array<number | null | undefined>; competitorIds?: number[] },
): Promise<PunchChanges> {
  const cards = scope
    ? [...new Set(scope.cards.filter((card): card is number => card != null))]
    : undefined;
  const competitorIds = scope?.competitorIds ?? [];
  let aliases: ControlAliases | undefined;
  // A start can make another pending punch match. Continue until no assignment changes.
  for (;;) {
    const pending = await tx.punch.findMany({
      where: {
        eventId,
        competitorId: null,
        superseded: false,
        ...(cards ? { card: { in: cards } } : {}),
      },
      orderBy: [{ punchTime: 'asc' }, { id: 'asc' }],
    });
    let assignments = 0;
    for (const punch of pending) {
      const candidates = await tx.competitor.findMany({
        where: { card: punch.card, class: { eventId } },
        select: { id: true, startTime: true, finishTime: true },
      });
      const competitorId = matchPunch(punch.punchTime, candidates);
      if (competitorId !== null) {
        await tx.punch.update({ where: { id: punch.id }, data: { competitorId } });
        assignments++;
      }
    }
    const active = await tx.punch.findMany({
      where: {
        eventId,
        competitorId: { not: null },
        superseded: false,
        ...(cards
          ? { OR: [{ card: { in: cards } }, { competitorId: { in: competitorIds } }] }
          : {}),
      },
      distinct: ['competitorId'],
      select: { competitorId: true },
    });
    for (const { competitorId } of active) {
      if (competitorId === null) continue;
      aliases ??= await loadControlAliases(tx, eventId);
      await projectCompetitor(tx, eventId, competitorId, changes, aliases);
    }
    if (assignments === 0 || assignments === pending.length) break;
  }
  return changes;
}

/**
 * Runs a change of courses or control codes and brings the projections of the
 * punch ledger up to date: splits carry the code of the control, and a status
 * evaluated from delivered card punches is written again when it differs. A
 * status corrected by hand stays when the change does not affect that run.
 * Competitors with a web readout are handled by `reevaluateReadoutsAfter`.
 */
export async function reevaluateCardPunchesAfter(
  tx: PunchTx,
  { eventId, actorId }: { eventId: string; actorId: number },
  change: () => Promise<void>,
): Promise<PunchChanges> {
  const observations = await tx.punch.findMany({
    where: {
      eventId,
      superseded: false,
      competitorId: { not: null },
      receipts: { some: { source: 'READOUT' } },
    },
    include: { receipts: { orderBy: { id: 'asc' } } },
  });
  const webReadouts = new Set(
    observations.length === 0
      ? []
      : (
          await tx.cardReadout.findMany({
            where: {
              eventId,
              competitorId: { not: null },
              status: { in: [...EFFECTIVE_READOUT_STATUSES] },
            },
            select: { competitorId: true },
          })
        ).map((row) => row.competitorId),
  );
  const cards = new Map<number, Observation[]>();
  for (const punch of observations) {
    if (punch.competitorId === null || webReadouts.has(punch.competitorId)) continue;
    cards.set(punch.competitorId, [...(cards.get(punch.competitorId) ?? []), punch]);
  }
  const evaluate = async () => {
    const contexts = await loadReadoutContexts(tx, eventId, [...cards.keys()]);
    return new Map(
      [...contexts].flatMap(([id, context]) => {
        const punches = cards.get(id) ?? [];
        const start = earliest(punches, 0)?.punchTime ?? null;
        const finish = earliest(punches, -1, start ?? context.competitor.startTime);
        if (!finish) return [];
        const evaluation = evaluatePunchesIn(context, eventId, {
          start,
          finish: finish.punchTime,
          punches,
        });
        return evaluation ? [[id, { context, evaluation }] as const] : [];
      }),
    );
  };

  const before = await evaluate();
  await change();
  const changes: PunchChanges = new Map();

  const aliases = await loadControlAliases(tx, eventId);
  const projected = await tx.punch.findMany({
    where: { eventId, superseded: false, splitId: { not: null } },
    select: {
      controlCode: true,
      split: {
        select: {
          id: true,
          controlCode: true,
          competitor: { select: { id: true, classId: true } },
        },
      },
    },
  });
  for (const { controlCode, split } of projected) {
    const code = controlCodeOf(aliases, controlCode);
    if (!split || split.controlCode === code) continue;
    await tx.split.update({ where: { id: split.id }, data: { controlCode: code } });
    changes.set(split.competitor.id, split.competitor.classId);
  }

  for (const [competitorId, { context, evaluation }] of await evaluate()) {
    const previous = before.get(competitorId)?.evaluation;
    if (previous?.evaluatedStatus === evaluation.evaluatedStatus) continue;
    const { competitor } = context;
    const data = { status: evaluation.status };
    const fieldChanges = detectCompetitorChanges(competitor, data);
    if (fieldChanges.length === 0) continue;
    await tx.competitor.update({
      where: { id: competitorId },
      data: { ...data, updatedAt: new Date() },
    });
    await createCompetitorProtocolEntries(tx, {
      eventId,
      competitorId,
      authorId: actorId,
      origin: 'FINISH',
      changes: fieldChanges,
    });
    changes.set(competitorId, competitor.classId);
  }
  return changes;
}

export async function ingestPunches(
  client: AppPrismaClient,
  auth: AuthzAuthContext | undefined,
  eventId: string,
  input: PunchBatch,
): Promise<PunchResult[]> {
  if (!auth?.isAuthenticated || auth.type !== 'jwt') throw new AuthzError('User JWT required', 401);
  const { userId } = await requireEventOwnerOrAdmin(client, auth, eventId);
  return ingestAuthorizedPunches(client, userId!, eventId, input);
}

export async function ingestYarocPunches(
  client: AppPrismaClient,
  eventId: string,
  owner: string,
  generation: number,
  input: PunchBatch,
  scope: RadioScope = 'event',
): Promise<PunchResult[]> {
  const session = await client.yarocSession.findUniqueOrThrow({
    where: sessionWhere(eventId, scope),
  });
  await requireEventOwnerOrAdmin(
    client,
    { isAuthenticated: true, type: 'jwt', userId: session.authorId },
    eventId,
  );
  return ingestAuthorizedPunches(client, session.authorId, eventId, input, {
    owner,
    generation,
    scope,
  });
}
async function ingestAuthorizedPunches(
  client: AppPrismaClient,
  userId: number,
  eventId: string,
  input: PunchBatch,
  fence?: { owner: string; generation: number; scope?: RadioScope },
): Promise<PunchResult[]> {
  const batch = punchBatchSchema.parse(input);
  const { results, changes } = await eventPunchTransaction(client, eventId, async (tx) => {
    if (fence) {
      const active = await assertRadioFence(
        tx,
        eventId,
        batch.deviceId.replace(/^yaroc:/, ''),
        fence,
      );
      if (
        fence.scope === 'system' &&
        batch.punches.some(
          (punch) =>
            new Date(punch.punchTime) < active.startedAt ||
            new Date(punch.punchTime) > new Date(Date.now() + 60_000),
        )
      )
        throw new Error('Punch outside current system collection window');
    }
    const results: Array<{ clientPunchId: string; punchId: number; duplicate: boolean }> = [];
    let newReceipts = false;
    for (const item of batch.punches) {
      const identity = { eventId, deviceId: batch.deviceId, clientPunchId: item.clientPunchId };
      const punchTime = new Date(item.punchTime);
      const receivedAt = new Date(item.receivedAt);
      const existing = await tx.punchReceipt.findUnique({
        where: { eventId_deviceId_clientPunchId: identity },
        include: { punch: true },
      });
      if (existing) {
        if (
          existing.source !== batch.source ||
          existing.stationSerial !== (item.stationSerial ?? null) ||
          (!fence && existing.receivedAt.getTime() !== receivedAt.getTime()) ||
          existing.punch.card !== item.card ||
          existing.punch.controlCode !== item.controlCode ||
          existing.punch.punchTime.getTime() !== punchTime.getTime()
        ) {
          throw new PunchConflictError('clientPunchId was already used for a different payload');
        }
        results.push({
          clientPunchId: item.clientPunchId,
          punchId: existing.punchId,
          duplicate: true,
        });
        continue;
      }
      const physical = { eventId, card: item.card, controlCode: item.controlCode, punchTime };
      let punch = await tx.punch.findUnique({
        where: { eventId_card_controlCode_punchTime: physical },
      });
      const duplicate = punch !== null;
      punch ??= await tx.punch.create({ data: physical });
      await tx.punchReceipt.create({
        data: {
          ...identity,
          source: batch.source,
          punchId: punch.id,
          stationSerial: item.stationSerial,
          receivedAt,
          authorId: userId,
        },
      });
      newReceipts = true;
      results.push({ clientPunchId: item.clientPunchId, punchId: punch.id, duplicate });
    }
    const changes = newReceipts
      ? await reconcileEventPunches(tx, eventId, new Map(), {
          cards: batch.punches.map((punch) => punch.card),
        })
      : new Map<number, number>();
    const assigned = await tx.punch.findMany({
      where: { id: { in: results.map((item) => item.punchId) } },
      select: { id: true, competitorId: true },
    });
    const byId = new Map(assigned.map((punch) => [punch.id, punch.competitorId]));
    return {
      changes,
      results: results.map((item): PunchResult => {
        const competitorId = byId.get(item.punchId);
        return {
          clientPunchId: item.clientPunchId,
          status: item.duplicate ? 'DUPLICATE' : competitorId ? 'STORED' : 'UNKNOWN_CARD',
          ...(competitorId ? { competitorId } : {}),
        };
      }),
    };
  });
  await publishPunchChanges(eventId, changes);
  return results;
}
