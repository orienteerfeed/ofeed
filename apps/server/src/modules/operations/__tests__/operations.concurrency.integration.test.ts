import { randomUUID } from 'node:crypto';
import { COMMAND_ENVELOPE_VERSION, getCommandDefinition, type CommandType } from '@repo/event-core';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPrismaClient } from '../../../db/prisma-client.js';

const settings = vi.hoisted(() => ({ url: process.env.OPERATIONS_TEST_DATABASE_URL }));
if (settings.url) {
  const url = new URL(settings.url);
  if (
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    !/^\/ofeed_operations_test(?:_|$)/.test(url.pathname)
  )
    throw new Error('Operations tests require a disposable local ofeed_operations_test database');
}
vi.mock('../../../utils/context.js', async () => {
  const { createPrismaClient: create } = await import('../../../db/prisma-client.js');
  return { default: create(settings.url ?? 'mysql://root@127.0.0.1:13380/ofeed_operations_test') };
});
vi.mock('../../../utils/subscriptionUtils.js', () => ({
  publishUpdatedCompetitor: vi.fn().mockResolvedValue(undefined),
  publishUpdatedCompetitors: vi.fn().mockResolvedValue(undefined),
}));

import client from '../../../utils/context.js';
import { deleteAllEventData } from '../../event/event.service.js';
import { eventPunchTransaction } from '../../punch/punch-write.js';
import { grantEventOwnership } from '../../organizer/ownership.js';
import { setEventMemberRoles } from '../../organizer/event-staff.service.js';
import {
  ingestCommands,
  issueOfflineGrant,
  listChanges,
  revokeOfflineGrant,
} from '../operations.service.js';

const url = settings.url ?? 'mysql://root@127.0.0.1:13380/ofeed_operations_test';

describe.skipIf(!settings.url)('offline operations on disposable MariaDB (ADR 0034)', () => {
  const second = createPrismaClient(url);
  const third = createPrismaClient(url);
  const START = new Date('2026-12-20T09:00:00Z');
  let eventId: string;
  let userId: number;
  let sportId: number;
  let currencyId: number;
  let auth: { isAuthenticated: true; type: 'jwt'; userId: number };
  let sequence: number;

  beforeEach(async () => {
    sequence = 0;
    userId = (
      await client.user.create({
        data: {
          email: `${randomUUID()}@ops.invalid`,
          firstname: 'Ops',
          lastname: 'Test',
          password: 'fixture-only',
        },
      })
    ).id;
    auth = { isAuthenticated: true, type: 'jwt', userId };
    sportId = (await client.sport.create({ data: { name: `ops-${randomUUID()}` } })).id;
    currencyId = (
      await client.currency.upsert({
        where: { iso4217Alpha3: 'ZZP' },
        create: { name: 'Ops fixture', iso4217Alpha3: 'ZZP' },
        update: {},
      })
    ).id;
    eventId = (
      await client.event.create({
        data: {
          name: 'Ops fixture',
          date: START,
          sportId,
          currencyId,
          createdById: userId,
          defaultStartMode: 'StartList',
        },
      })
    ).id;
    await client.$transaction((tx) => grantEventOwnership(tx, { eventId, userId }));
  });
  afterEach(async () => {
    await client.auditLog.deleteMany({ where: { eventId } });
    await client.operationCommand.deleteMany({ where: { eventId } });
    await client.operationAggregate.deleteMany({ where: { eventId } });
    await client.offlineGrant.deleteMany({ where: { eventId } });
    await deleteAllEventData(eventId);
    await client.event.deleteMany({ where: { id: eventId } });
    await client.user.deleteMany({ where: { id: userId } });
  });
  afterAll(async () => {
    await second.$disconnect();
    await third.$disconnect();
    await client.$disconnect();
  });

  const readoutPayload = (card: number, contentHash: string) => ({
    transponderId: `si:${card}`,
    readAtMs: START.getTime(),
    contentHash,
    evidence: {
      start: null,
      finish: { timeMs: START.getTime() - 1000, ambiguous: false },
      check: null,
      punches: [{ controlCode: 31, timeMs: START.getTime() - 5000, ambiguous: false }],
      precisionMs: 1000,
    },
  });
  const envelope = (
    card: number,
    contentHash: string,
    overrides: Record<string, unknown> = {},
    commandType: CommandType = 'timing.readout.record',
  ) => {
    sequence += 1;
    return {
      envelopeVersion: COMMAND_ENVELOPE_VERSION,
      commandId: randomUUID(),
      commandType,
      schemaVersion: 1,
      organizationId: null,
      eventId,
      actorId: userId,
      deviceId: 'desk-1',
      deviceSequence: sequence,
      aggregateType: 'timing',
      aggregateId: `si:${card}`,
      expectedAggregateVersion: null,
      createdAt: new Date().toISOString(),
      payload: readoutPayload(card, contentHash),
      authorizationGrantId: null,
      correlationId: randomUUID(),
      dependencies: [],
      ...overrides,
    };
  };

  it('applies one command once when two connections deliver it at the same time', async () => {
    const command = envelope(8_001_001, 'a'.repeat(32));
    const [first, other] = await Promise.all([
      ingestCommands(client, auth, eventId, [command]),
      ingestCommands(second, auth, eventId, [command]),
    ]);
    expect(first.outcomes[0]).toMatchObject({ status: 'APPLIED' });
    expect(other.outcomes[0]).toEqual(first.outcomes[0]);
    expect(await client.operationCommand.count({ where: { eventId } })).toBe(1);
    expect(await client.cardReadout.count({ where: { eventId } })).toBe(1);
  });

  it('survives a lost acknowledgment: the retry returns the original outcome and adds nothing', async () => {
    const command = envelope(8_001_002, 'b'.repeat(32));
    const original = await ingestCommands(client, auth, eventId, [command]);
    // The response never reached the device; it sends the same envelope again, later and on another connection.
    const retry = await ingestCommands(second, auth, eventId, [command]);
    expect(retry.outcomes[0]).toEqual(original.outcomes[0]);
    expect(await client.cardReadout.count({ where: { eventId } })).toBe(1);
  });

  it('waits for a REST-style writer holding the event lock instead of interleaving with it', async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered: () => void = () => undefined;
    const lockTaken = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const writer = eventPunchTransaction(second, eventId, async () => {
      entered();
      await held;
    });
    await lockTaken;

    let finished = false;
    const ingest = ingestCommands(client, auth, eventId, [
      envelope(8_001_003, 'c'.repeat(32)),
    ]).then((result) => {
      finished = true;
      return result;
    });
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(finished).toBe(false);
    release();
    await writer;
    const result = await ingest;
    expect(result.outcomes[0]).toMatchObject({ status: 'APPLIED' });
  });

  it('issues and revokes grants under the same event lock as the commands', async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered: () => void = () => undefined;
    const lockTaken = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const writer = eventPunchTransaction(second, eventId, async () => {
      entered();
      await held;
    });
    await lockTaken;
    let issued = false;
    const issuing = issueOfflineGrant(client, auth, eventId, { deviceId: 'tablet', hours: 2 }).then(
      (token) => {
        issued = true;
        return token;
      },
    );
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(issued).toBe(false);
    release();
    await writer;
    const token = await issuing;
    expect(token.authorityEpoch).toBe(1);

    // Revocation waits for the lock too, and a revoked grant cannot be used.
    let revoked = false;
    const writer2 = eventPunchTransaction(second, eventId, async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const revoking = revokeOfflineGrant(client, auth, eventId, token.grantId).then(() => {
      revoked = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(revoked).toBe(false);
    await writer2;
    await revoking;
    expect(
      (await client.offlineGrant.findUniqueOrThrow({ where: { id: token.grantId } })).revokedAt,
    ).not.toBeNull();
  });

  // Readout ordering and reassignment (ADR 0024, review findings).
  const timedReadout = (
    card: number,
    hash: string,
    readAtOffsetMs: number,
    finishOffsetMs: number,
  ) =>
    envelope(card, hash, {
      payload: {
        ...readoutPayload(card, hash),
        readAtMs: START.getTime() + readAtOffsetMs,
        evidence: {
          start: { timeMs: START.getTime(), ambiguous: false },
          finish: { timeMs: START.getTime() + finishOffsetMs, ambiguous: false },
          check: null,
          punches: [],
          precisionMs: 1000,
        },
      },
    });
  const readoutOp = (
    commandType: 'readout.assign' | 'readout.void',
    readoutCommandId: string,
    payload: Record<string, unknown>,
  ) => {
    const definition = getCommandDefinition(commandType);
    if (!definition) throw new Error(commandType);
    return envelope(0, 'x'.repeat(32), {
      commandType,
      aggregateType: definition.aggregateType,
      aggregateId: readoutCommandId,
      payload: { readoutCommandId, ...payload },
    });
  };
  const makeCompetitor = async (card: number, registration: string) => {
    const cls =
      (await client.class.findFirst({ where: { eventId } })) ??
      (await client.class.create({ data: { eventId, name: 'H21' } }));
    return client.competitor.create({
      data: {
        classId: cls.id,
        firstname: registration,
        lastname: 'Runner',
        registration,
        card,
        status: 'Inactive',
        startTime: START,
      },
    });
  };
  const finishOf = async (competitorId: number) =>
    (await client.competitor.findUniqueOrThrow({ where: { id: competitorId } })).finishTime;

  it('keeps a delayed older readout from replacing the newer result and voids consistently', async () => {
    const card = 8_300_001;
    const competitor = await makeCompetitor(card, 'ORD0001');
    const newer = timedReadout(card, 'a'.repeat(32), 60_000, 3_600_000);
    const older = timedReadout(card, 'b'.repeat(32), 1_000, 1_800_000);

    await ingestCommands(client, auth, eventId, [newer]);
    expect((await finishOf(competitor.id))?.getTime()).toBe(START.getTime() + 3_600_000);

    // The offline workstation uploads the older read afterwards.
    const late = await ingestCommands(client, auth, eventId, [older]);
    expect(late.outcomes[0]).toMatchObject({ status: 'APPLIED' });
    expect((await finishOf(competitor.id))?.getTime()).toBe(START.getTime() + 3_600_000);
    const stored = await client.cardReadout.findMany({ where: { eventId } });
    expect(stored).toHaveLength(2);
    expect(stored.find((row) => row.commandId === older.commandId)).toMatchObject({
      status: 'ASSIGNED',
      resultBefore: null,
    });

    // Voiding the late older readout changes nothing; voiding the newer one
    // brings the older one back, and voiding that restores the original result.
    const voidOlder = readoutOp('readout.void', older.commandId, { reason: null });
    await ingestCommands(client, auth, eventId, [voidOlder]);
    expect((await finishOf(competitor.id))?.getTime()).toBe(START.getTime() + 3_600_000);
    const voidNewer = readoutOp('readout.void', newer.commandId, { reason: null });
    await ingestCommands(client, auth, eventId, [voidNewer]);
    expect(await finishOf(competitor.id)).toBeNull();
  });

  it('restores the former competitor when a readout is assigned to another one', async () => {
    const card = 8_300_002;
    // The card belongs to nobody known: the readout waits for a manual assignment.
    const a = await makeCompetitor(8_300_010, 'ORD0010');
    const b = await makeCompetitor(8_300_011, 'ORD0011');
    const record = timedReadout(card, 'e'.repeat(32), 1_000, 2_400_000);
    await ingestCommands(client, auth, eventId, [record]);
    const assign = (competitorId: number) =>
      readoutOp('readout.assign', record.commandId, { competitorId });

    await ingestCommands(client, auth, eventId, [assign(a.id)]);
    expect((await finishOf(a.id))?.getTime()).toBe(START.getTime() + 2_400_000);

    // A second operator assigns the same readout to somebody else.
    const moved = await ingestCommands(client, auth, eventId, [assign(b.id)]);
    expect(moved.outcomes[0]).toMatchObject({ status: 'APPLIED' });
    expect(moved.touchedCompetitorIds.sort()).toEqual([a.id, b.id].sort());
    // A no longer carries B's run, B has it, and the readout belongs to B only.
    expect(await finishOf(a.id)).toBeNull();
    expect((await client.competitor.findUniqueOrThrow({ where: { id: a.id } })).status).toBe(
      'Inactive',
    );
    expect((await finishOf(b.id))?.getTime()).toBe(START.getTime() + 2_400_000);
    expect(
      (await client.cardReadout.findFirstOrThrow({ where: { commandId: record.commandId } }))
        .competitorId,
    ).toBe(b.id);

    // Voiding the readout now restores B to the state before it, not A's.
    await ingestCommands(client, auth, eventId, [
      readoutOp('readout.void', record.commandId, { reason: null }),
    ]);
    expect(await finishOf(b.id)).toBeNull();
  });

  it('never lets the change-feed cursor skip a command committed by a concurrent writer', async () => {
    const connections = [client, second, third];
    const total = 24;
    const commands = Array.from({ length: total }, (_, index) =>
      envelope(8_100_000 + index, index.toString(16).padStart(32, '0'), {
        deviceId: `desk-${index % 3}`,
        deviceSequence: Math.floor(index / 3) + 1,
      }),
    );
    let writing = true;
    const seen = new Set<string>();
    let cursor = 0;
    const reader = (async () => {
      const readerAuth = auth;
      while (writing || seen.size < total) {
        const page = await listChanges(client, readerAuth, eventId, cursor, 5, 1);
        for (const change of page.changes) seen.add(change.commandId);
        cursor = page.nextCursor;
        if (!writing && !page.hasMore && page.changes.length === 0) break;
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    })();
    const outcomes = await Promise.all(
      commands.map((command, index) =>
        ingestCommands(connections[index % 3]!, auth, eventId, [command]),
      ),
    );
    writing = false;
    await reader;
    expect(outcomes.every((o) => o.outcomes[0]?.status === 'APPLIED')).toBe(true);
    expect(seen.size).toBe(total);
    const rows = await client.operationCommand.findMany({
      where: { eventId },
      orderBy: { serverSequence: 'asc' },
      select: { commandId: true },
    });
    expect(new Set(rows.map((row) => row.commandId))).toEqual(seen);
  });

  it('does not apply commands captured before a data reset to newly imported competitors', async () => {
    const card = 8_200_001;
    const staleCommand = envelope(card, 'd'.repeat(32), { dataEpoch: 1 });

    await deleteAllEventData(eventId);
    expect((await client.event.findUniqueOrThrow({ where: { id: eventId } })).dataEpoch).toBe(2);
    const cls = await client.class.create({ data: { eventId, name: 'H21' } });
    const competitor = await client.competitor.create({
      data: {
        classId: cls.id,
        firstname: 'New',
        lastname: 'Import',
        registration: 'TST0001',
        card,
        status: 'Inactive',
      },
    });

    const result = await ingestCommands(client, auth, eventId, [staleCommand]);
    expect(result.outcomes[0]).toMatchObject({ status: 'REJECTED', code: 'DATA_EPOCH_STALE' });
    expect(result.dataEpoch).toBe(2);
    expect(await client.cardReadout.count({ where: { eventId } })).toBe(0);
    expect(
      (await client.competitor.findUniqueOrThrow({ where: { id: competitor.id } })).status,
    ).toBe('Inactive');
    // The audit trail keeps the refused command.
    expect(await client.operationCommand.count({ where: { eventId, status: 'REJECTED' } })).toBe(1);

    // A device that resynchronized (new epoch) is accepted and projections restart from cursor 0.
    const fresh = await ingestCommands(client, auth, eventId, [
      envelope(card, 'e'.repeat(32), { dataEpoch: 2 }),
    ]);
    expect(fresh.outcomes[0]).toMatchObject({ status: 'APPLIED' });
    const feed = await listChanges(client, auth, eventId, 0, 50, 1);
    expect(feed).toMatchObject({ resetRequired: true, nextCursor: 0, dataEpoch: 2 });
    const reloaded = await listChanges(client, auth, eventId, 0, 50, 2);
    expect(reloaded.changes).toHaveLength(1);
  });

  it('revokes pending work of removed staff and keeps the rest of the batch consistent', async () => {
    const staff = await client.user.create({
      data: {
        email: `${randomUUID()}@ops.invalid`,
        firstname: 'Staff',
        lastname: 'Member',
        password: 'fixture-only',
      },
    });
    try {
      await setEventMemberRoles(client, auth, { eventId, userId: staff.id, roles: ['TIMING'] });
      const staffAuth = { isAuthenticated: true as const, type: 'jwt' as const, userId: staff.id };
      const make = (card: number) =>
        envelope(card, card.toString(16).padStart(32, '0'), {
          actorId: staff.id,
          deviceId: 'tablet',
        });
      const ok = await ingestCommands(client, staffAuth, eventId, [make(8_300_001)]);
      expect(ok.outcomes[0], JSON.stringify(ok.outcomes[0])).toMatchObject({ status: 'APPLIED' });

      await client.eventMember.deleteMany({ where: { eventId, userId: staff.id } });
      await expect(
        ingestCommands(client, staffAuth, eventId, [make(8_300_002)]),
      ).rejects.toMatchObject({ statusCode: 404 });
    } finally {
      await client.operationCommand.deleteMany({ where: { eventId } });
      await client.eventMember.deleteMany({ where: { userId: staff.id } });
      await client.user.delete({ where: { id: staff.id } });
    }
  });
});
