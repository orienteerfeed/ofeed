import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';

import { InvalidCommandError, OfflineJournal } from '@/lib/offline';

const EVENT = 'event-1';
let counter = 0;
const nextId = () => {
  counter += 1;
  return `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`;
};

async function journal(factory = new IDBFactory()) {
  return OfflineJournal.open(factory, nextId);
}

const readout = {
  eventId: EVENT,
  organizationId: null,
  actorId: 7,
  commandType: 'timing.readout.record' as const,
  aggregateId: 'si:8001234',
  payload: { transponderId: 'si:8001234' },
};

describe('offline journal', () => {
  it('persists commands with a monotonic device sequence', async () => {
    const factory = new IDBFactory();
    const first = await journal(factory);
    const a = await first.enqueue(readout, 1_000, nextId);
    const b = await first.enqueue(readout, 2_000, nextId);
    expect([a.deviceSequence, b.deviceSequence]).toEqual([1, 2]);
    expect(a.deviceId).toMatch(/^web-/);
    expect(a.aggregateType).toBe('timing');
    first.close();

    // Survives a reload: same device id, sequence continues.
    const reopened = await journal(factory);
    expect(reopened.deviceId).toBe(a.deviceId);
    const c = await reopened.enqueue(readout, 3_000, nextId);
    expect(c.deviceSequence).toBe(3);
    const entries = await reopened.entries(EVENT);
    expect(entries.map(e => e.envelope.commandId)).toEqual([
      a.commandId,
      b.commandId,
      c.commandId,
    ]);
    expect(entries.every(e => e.status === 'PENDING')).toBe(true);
  });

  it('uses a new device id after storage was wiped', async () => {
    const a = await journal();
    const b = await journal();
    expect(a.deviceId).not.toBe(b.deviceId);
  });

  it('rejects invalid commands without consuming a sequence number', async () => {
    const j = await journal();
    await expect(
      j.enqueue({ ...readout, aggregateId: '' }, 1_000, nextId)
    ).rejects.toBeInstanceOf(InvalidCommandError);
    const ok = await j.enqueue(readout, 1_000, nextId);
    expect(ok.deviceSequence).toBe(1);
    expect(await j.entries(EVENT)).toHaveLength(1);
  });

  it('keeps events apart and stores the change cursor with the changes', async () => {
    const j = await journal();
    await j.enqueue(readout, 1_000, nextId);
    await j.enqueue({ ...readout, eventId: 'event-2' }, 1_000, nextId);
    expect(await j.entries(EVENT)).toHaveLength(1);

    expect(await j.getCursor(EVENT)).toBe(0);
    await j.appendChanges(
      EVENT,
      [
        {
          serverSequence: 4,
          commandId: nextId(),
          commandType: 'card.assign',
          aggregateType: 'cardAssignment',
          aggregateId: 'si:1',
          deviceId: 'other',
          payload: {},
          receivedAt: new Date(0).toISOString(),
        },
      ],
      4
    );
    await j.appendChanges(EVENT, [], 2);
    expect(await j.getCursor(EVENT)).toBe(4);
    expect((await j.changes(EVENT)).map(c => c.serverSequence)).toEqual([4]);
    expect(await j.changes('event-2')).toEqual([]);
  });

  it('prunes only acknowledged commands already pulled back', async () => {
    const j = await journal();
    const a = await j.enqueue(readout, 1_000, nextId);
    const b = await j.enqueue(readout, 1_000, nextId);
    const entries = await j.entries(EVENT);
    await j.saveEntries([
      {
        ...entries[0]!,
        status: 'ACKNOWLEDGED',
        outcome: {
          status: 'APPLIED',
          commandId: a.commandId,
          aggregateVersion: 1,
          serverSequence: 5,
        },
      },
      {
        ...entries[1]!,
        status: 'REJECTED',
        outcome: {
          status: 'REJECTED',
          commandId: b.commandId,
          code: 'FORBIDDEN',
          reason: 'x',
        },
      },
    ]);
    expect(await j.prune(EVENT, 4)).toBe(0);
    expect(await j.prune(EVENT, 5)).toBe(1);
    expect((await j.entries(EVENT)).map(e => e.status)).toEqual(['REJECTED']);
  });
});
