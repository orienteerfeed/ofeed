import type { CommandEnvelope, CommandOutcome } from '@repo/event-core';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';

import {
  createRestTransport,
  OfflineJournal,
  SyncEngine,
  TransportError,
  type ChangePage,
  type SyncTransport,
} from '@/lib/offline';

const EVENT = 'event-1';
let counter = 0;
const nextId = () => {
  counter += 1;
  return `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`;
};

function command(aggregateId: string, dependencies: string[] = []) {
  return {
    eventId: EVENT,
    organizationId: null,
    actorId: 7,
    commandType: 'card.assign' as const,
    aggregateId,
    payload: { competitorId: 1, transponderId: aggregateId },
    dependencies,
  };
}

class FakeServer implements SyncTransport {
  received: CommandEnvelope[] = [];
  applied: Array<{ envelope: CommandEnvelope; serverSequence: number }> = [];
  fail: TransportError | null = null;
  authorityEpoch = 1;
  dataEpoch = 1;
  decide: (
    envelope: CommandEnvelope
  ) => CommandOutcome['status'] | 'DEPENDENCY_MISSING' = () => 'APPLIED';

  async submit(_eventId: string, commands: readonly CommandEnvelope[]) {
    if (this.fail) throw this.fail;
    const outcomes: CommandOutcome[] = commands.map(envelope => {
      this.received.push(envelope);
      const previous = this.applied.find(
        a => a.envelope.commandId === envelope.commandId
      );
      if (previous) {
        return {
          status: 'APPLIED',
          commandId: envelope.commandId,
          aggregateVersion: 1,
          serverSequence: previous.serverSequence,
        };
      }
      if ((envelope.dataEpoch ?? 1) < this.dataEpoch) {
        return {
          status: 'REJECTED',
          commandId: envelope.commandId,
          code: 'DATA_EPOCH_STALE',
          reason: 'reset',
        };
      }
      const decision = this.decide(envelope);
      if (decision === 'DEPENDENCY_MISSING') {
        return {
          status: 'REJECTED',
          commandId: envelope.commandId,
          code: 'DEPENDENCY_MISSING',
          reason: 'later',
        };
      }
      if (decision === 'CONFLICT') {
        return {
          status: 'CONFLICT',
          commandId: envelope.commandId,
          reason: 'taken',
          currentVersion: 1,
        };
      }
      if (decision === 'REJECTED') {
        return {
          status: 'REJECTED',
          commandId: envelope.commandId,
          code: 'FORBIDDEN',
          reason: 'no',
        };
      }
      const serverSequence = this.applied.length + 1;
      this.applied.push({ envelope, serverSequence });
      return {
        status: 'APPLIED',
        commandId: envelope.commandId,
        aggregateVersion: 1,
        serverSequence,
      };
    });
    return {
      outcomes,
      serverSequence: this.applied.length,
      authorityEpoch: this.authorityEpoch,
      dataEpoch: this.dataEpoch,
    };
  }

  async changes(
    _eventId: string,
    after: number,
    limit: number,
    clientDataEpoch?: number
  ): Promise<ChangePage> {
    if (this.fail) throw this.fail;
    const epochs = {
      authorityEpoch: this.authorityEpoch,
      dataEpoch: this.dataEpoch,
    };
    if ((clientDataEpoch ?? 1) < this.dataEpoch) {
      return {
        changes: [],
        nextCursor: 0,
        hasMore: false,
        resetRequired: true,
        ...epochs,
      };
    }
    const page = this.applied
      .filter(a => a.serverSequence > after)
      .slice(0, limit);
    const last = page[page.length - 1];
    return {
      changes: page.map(a => ({
        serverSequence: a.serverSequence,
        commandId: a.envelope.commandId,
        commandType: a.envelope.commandType,
        aggregateType: a.envelope.aggregateType,
        aggregateId: a.envelope.aggregateId,
        deviceId: a.envelope.deviceId,
        payload: a.envelope.payload,
        receivedAt: new Date(0).toISOString(),
      })),
      nextCursor: last ? last.serverSequence : after,
      ...epochs,
      hasMore:
        this.applied.filter(a => a.serverSequence > after).length > limit,
    };
  }
}

async function setup(now = { value: 1_000 }, actorId?: number | null) {
  const journal = await OfflineJournal.open(new IDBFactory(), nextId);
  const server = new FakeServer();
  const engine = new SyncEngine({
    journal,
    transport: server,
    eventId: EVENT,
    ...(actorId === undefined ? {} : { actorId }),
    now: () => now.value,
    random: () => 1,
    locks: null,
  });
  return { journal, server, engine, now };
}

describe('sync engine', () => {
  it('pushes pending commands, pulls them back and prunes them', async () => {
    const { journal, server, engine } = await setup();
    await journal.enqueue(command('si:1'), 1_000, nextId);
    await journal.enqueue(command('si:2'), 1_000, nextId);
    await engine.syncOnce();
    expect(server.applied).toHaveLength(2);
    expect(await journal.getCursor(EVENT)).toBe(2);
    expect(await journal.entries(EVENT)).toEqual([]);
    expect(engine.getStatus()).toMatchObject({
      cloud: 'reachable',
      serverSequence: 2,
    });
    expect(engine.indicator(true)).toMatchObject({
      state: 'ONLINE_SYNCED',
      fullySynchronized: true,
    });
  });

  it('submits only the commands of the signed-in user and keeps the others for their author', async () => {
    const { journal, server, engine } = await setup({ value: 1_000 }, 8);
    await journal.enqueue(command('si:mine'), 1_000, nextId); // actor 7 (the other user)
    await journal.enqueue({ ...command('si:own'), actorId: 8 }, 1_000, nextId);
    await engine.syncOnce();
    expect(server.received.map(e => e.aggregateId)).toEqual(['si:own']);
    // The foreign command is untouched: still pending, not rejected, not counted.
    const left = await journal.entries(EVENT);
    expect(left.map(e => [e.envelope.aggregateId, e.status])).toEqual([
      ['si:mine', 'PENDING'],
    ]);
    expect(engine.getStatus().summary.pending).toBe(0);

    // Its author signs in again on the same browser and the command goes out.
    const author = new SyncEngine({
      journal,
      transport: server,
      eventId: EVENT,
      actorId: 7,
      now: () => 1_000,
      random: () => 1,
      locks: null,
    });
    await author.syncOnce();
    expect(server.received.map(e => e.aggregateId)).toContain('si:mine');
  });

  it('submits nothing while nobody is signed in', async () => {
    const { journal, server, engine } = await setup({ value: 1_000 }, null);
    await journal.enqueue(command('si:1'), 1_000, nextId);
    await engine.syncOnce();
    expect(server.received).toEqual([]);
    expect(await journal.entries(EVENT)).toHaveLength(1);
  });

  it('keeps commands durable while offline and retries with backoff', async () => {
    const { journal, server, engine, now } = await setup();
    await journal.enqueue(command('si:1'), 1_000, nextId);
    server.fail = new TransportError('Failed to fetch', 'network');
    await engine.syncOnce();
    const [entry] = await journal.entries(EVENT);
    expect(entry).toMatchObject({
      status: 'PENDING',
      attempts: 1,
      lastError: 'Failed to fetch',
    });
    expect(entry!.nextAttemptAtMs).toBe(2_000);
    expect(engine.indicator(false).state).toBe('OFFLINE');
    // navigator.onLine alone is not trusted: the cloud was unreachable.
    expect(engine.indicator(true).state).toBe('CLOUD_UNAVAILABLE');

    server.fail = null;
    await engine.syncOnce();
    expect(server.applied).toHaveLength(0);
    now.value = 2_000;
    await engine.syncOnce();
    expect(server.applied).toHaveLength(1);
  });

  it('resends safely after a lost response (idempotent commandId)', async () => {
    const { journal, server, engine } = await setup();
    const envelope = await journal.enqueue(command('si:1'), 1_000, nextId);
    const original = server.submit.bind(server);
    server.submit = vi.fn(async (eventId, commands) => {
      await original(eventId, commands);
      throw new TransportError('Connection reset', 'network');
    });
    await engine.syncOnce();
    server.submit = original;
    await engine.retryNow();
    expect(
      server.received.filter(e => e.commandId === envelope.commandId)
    ).toHaveLength(2);
    expect(server.applied).toHaveLength(1);
    expect(await journal.entries(EVENT)).toEqual([]);
  });

  it('holds an aggregate behind a conflict and surfaces rejections', async () => {
    const { journal, server, engine } = await setup();
    await journal.enqueue(command('si:1'), 1_000, nextId);
    await journal.enqueue(command('si:1'), 1_000, nextId);
    await journal.enqueue(command('si:2'), 1_000, nextId);
    server.decide = envelope =>
      envelope.aggregateId === 'si:1' ? 'CONFLICT' : 'REJECTED';
    await engine.syncOnce();
    const statuses = (await journal.entries(EVENT)).map(e => e.status);
    expect(statuses).toEqual(['CONFLICT', 'PENDING', 'REJECTED']);
    expect(engine.getStatus().summary).toMatchObject({
      conflicts: 1,
      rejected: 1,
      pending: 1,
    });
    expect(engine.indicator(true).state).toBe('CONFLICTS');
  });

  it('retries commands whose dependency has not reached the server', async () => {
    const { journal, server, engine, now } = await setup();
    await journal.enqueue(command('si:9'), 1_000, nextId);
    let first = true;
    server.decide = () => {
      if (first) {
        first = false;
        return 'DEPENDENCY_MISSING';
      }
      return 'APPLIED';
    };
    await engine.syncOnce();
    expect((await journal.entries(EVENT))[0]).toMatchObject({
      status: 'PENDING',
      attempts: 1,
    });
    now.value = 10_000;
    await engine.syncOnce();
    expect(server.applied).toHaveLength(1);
  });

  it('stops on expired sign-in and keeps the commands', async () => {
    const { journal, server, engine } = await setup();
    await journal.enqueue(command('si:1'), 1_000, nextId);
    server.fail = new TransportError('Sign-in expired', 'auth', 401);
    await engine.syncOnce();
    expect(engine.indicator(true).state).toBe('AUTH_EXPIRED');
    expect((await journal.entries(EVENT))[0]).toMatchObject({
      status: 'PENDING',
      attempts: 0,
    });
  });

  it('shares one round between concurrent sync calls', async () => {
    const { journal, server, engine } = await setup();
    await journal.enqueue(command('si:1'), 1_000, nextId);
    const spy = vi.spyOn(server, 'submit');
    await Promise.all([engine.syncOnce(), engine.syncOnce()]);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('sends a command saved during a running round right after it', async () => {
    const { journal, server, engine } = await setup();
    await journal.enqueue(command('si:1'), 1_000, nextId);
    const changes = server.changes.bind(server);
    let second: Promise<void> | null = null;
    // The outbox was already sent; the round is still pulling changes.
    server.changes = vi.fn<typeof changes>(async (...args) => {
      if (!second) {
        await journal.enqueue(command('si:2'), 1_000, nextId);
        second = engine.syncLatest();
      }
      return changes(...args);
    });
    await engine.syncOnce();
    expect(server.applied).toHaveLength(1);
    await second;
    expect(server.applied).toHaveLength(2);
  });
});

describe('epochs (ADR 0034)', () => {
  it('stamps new commands with the epochs learned from the server', async () => {
    const { journal, server, engine } = await setup();
    server.authorityEpoch = 3;
    server.dataEpoch = 2;
    await engine.syncOnce();
    const envelope = await journal.enqueue(command('si:1'), 1_000, nextId);
    expect(envelope).toMatchObject({ authorityEpoch: 3, dataEpoch: 2 });
    await engine.syncOnce();
    expect(server.applied).toHaveLength(1);
  });

  it('discards the projection after a data reset, keeps the audit and never applies old commands', async () => {
    const { journal, server, engine, now } = await setup();
    await journal.enqueue(command('si:1'), 1_000, nextId);
    await engine.syncOnce();
    expect(await journal.changes(EVENT)).toHaveLength(1);
    // A command captured against data epoch 1 stays on the device.
    server.fail = new TransportError('offline', 'network');
    const stale = await journal.enqueue(command('si:2'), 1_000, nextId);
    await engine.syncOnce();
    server.fail = null;

    // The organizer replaced the event data.
    server.dataEpoch = 2;
    server.applied = [];
    await engine.retryNow();

    expect(await journal.changes(EVENT)).toEqual([]);
    expect(await journal.getCursor(EVENT)).toBe(0);
    expect(await journal.getEpochs(EVENT)).toMatchObject({ dataEpoch: 2 });
    expect(engine.getStatus().projectionResets).toBe(1);
    // The obsolete command was refused, not replayed, and stays visible.
    expect(server.applied).toEqual([]);
    const kept = (await journal.entries(EVENT)).find(
      entry => entry.envelope.commandId === stale.commandId
    );
    expect(kept?.status).toBe('REJECTED');
    expect(kept?.outcome).toMatchObject({ code: 'DATA_EPOCH_STALE' });
    // Commands made after the reset carry the new epoch and apply.
    await journal.enqueue(command('si:3'), 2_000, nextId);
    now.value = 3_000;
    await engine.syncOnce();
    expect(server.applied).toHaveLength(1);
  });
});

describe('REST transport', () => {
  it('posts batches and maps HTTP failures to transport errors', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: { data: { outcomes: [], serverSequence: 3 } },
          }),
          {
            status: 200,
          }
        )
      )
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Too many commands' }), {
          status: 413,
        })
      )
      .mockResolvedValueOnce(new Response('oops', { status: 503 }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const transport = createRestTransport(fetchFn, 'https://api.example.test/');
    await expect(transport.submit('e 1', [])).resolves.toEqual({
      outcomes: [],
      serverSequence: 3,
    });
    expect(fetchFn).toHaveBeenCalledWith(
      'https://api.example.test/rest/v1/operations/events/e%201/commands',
      expect.objectContaining({ method: 'POST', body: '{"commands":[]}' })
    );
    await expect(transport.changes('e1', 0, 10)).rejects.toMatchObject({
      kind: 'auth',
    });
    await expect(transport.submit('e1', [])).rejects.toMatchObject({
      kind: 'client',
      message: 'Too many commands',
    });
    await expect(transport.submit('e1', [])).rejects.toMatchObject({
      kind: 'server',
      status: 503,
    });
    await expect(transport.submit('e1', [])).rejects.toMatchObject({
      kind: 'network',
    });
  });
});
