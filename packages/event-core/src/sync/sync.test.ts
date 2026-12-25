import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { deriveConnectionIndicator, type ConnectivityInputs } from './connectivity.js';
import {
  COMMAND_ENVELOPE_VERSION,
  listCommandDefinitions,
  validateEnvelope,
  type CommandEnvelope,
} from './envelope.js';
import { canonicalGrantPayload, checkGrant, type OfflineGrant } from './grants.js';
import { threeWayMerge } from './merge.js';
import {
  applyOutcomes,
  backoffMs,
  markRetry,
  newOutboxEntry,
  pruneAcknowledged,
  retryNow,
  selectBatch,
  summarizeOutbox,
  MAX_BACKOFF_MS,
} from './outbox.js';

let counter = 0;
function uuid(): string {
  counter += 1;
  return `00000000-0000-4000-8000-${counter.toString(16).padStart(12, '0')}`;
}

function envelope(partial: Partial<CommandEnvelope> = {}): CommandEnvelope {
  return {
    envelopeVersion: COMMAND_ENVELOPE_VERSION,
    commandId: uuid(),
    commandType: 'payment.record',
    schemaVersion: 1,
    organizationId: null,
    eventId: 'event-1',
    actorId: 7,
    deviceId: 'device-a',
    deviceSequence: 1,
    aggregateType: 'payment',
    aggregateId: uuid(),
    expectedAggregateVersion: null,
    createdAt: '2026-06-01T08:00:00.000Z',
    payload: { amountMinor: 25000, currency: 'CZK' },
    authorizationGrantId: null,
    correlationId: uuid(),
    dependencies: [],
    ...partial,
  };
}

describe('command envelope', () => {
  it('accepts a well-formed envelope', () => {
    expect(validateEnvelope(envelope())).toEqual([]);
  });

  it('rejects unknown commands, mismatched aggregates and bad ids', () => {
    const fields = validateEnvelope({
      ...envelope(),
      commandType: 'payment.delete',
      commandId: 'x',
    }).map(problem => problem.field);
    expect(fields).toEqual(expect.arrayContaining(['commandType', 'commandId']));
    expect(
      validateEnvelope({ ...envelope(), aggregateType: 'competitor' }).map(p => p.field)
    ).toContain('aggregateType');
  });

  it('rejects payload schemas newer than supported', () => {
    expect(validateEnvelope({ ...envelope(), schemaVersion: 99 }).map(p => p.field)).toContain(
      'schemaVersion'
    );
  });

  it('maps every command to a permission and a non-LWW policy', () => {
    for (const definition of listCommandDefinitions()) {
      expect(definition.permission).toBeTruthy();
      expect(definition.policy).not.toBe('LAST_WRITE_WINS');
    }
  });
});

describe('outbox', () => {
  it('keeps per-aggregate order and waits for dependencies', () => {
    const first = envelope({ deviceSequence: 1, aggregateId: 'a1', aggregateType: 'payment' });
    const second = envelope({ deviceSequence: 2, aggregateId: 'a1', aggregateType: 'payment' });
    const dependent = envelope({
      deviceSequence: 3,
      aggregateId: 'a2',
      dependencies: [first.commandId],
    });
    let entries = [second, dependent, first].map(item => newOutboxEntry(item, 0));
    entries = markRetry(entries, [first.commandId], 'timeout', 0, () => 0);

    const batch = selectBatch(entries, 0, 10).map(entry => entry.envelope.commandId);
    // first is backing off, so second (same aggregate) and dependent must wait.
    expect(batch).toEqual([]);
    expect(selectBatch(entries, 10_000, 10).map(e => e.envelope.commandId)).toEqual([
      first.commandId,
      second.commandId,
      dependent.commandId,
    ]);
  });

  it('can send one command per aggregate per round', () => {
    const first = envelope({ deviceSequence: 1, aggregateId: 'a1', aggregateType: 'payment' });
    const second = envelope({ deviceSequence: 2, aggregateId: 'a1', aggregateType: 'payment' });
    const other = envelope({ deviceSequence: 3, aggregateId: 'a2', aggregateType: 'payment' });
    const entries = [first, second, other].map(item => newOutboxEntry(item, 0));
    expect(
      selectBatch(entries, 0, 10, { onePerAggregate: true }).map(e => e.envelope.commandId)
    ).toEqual([first.commandId, other.commandId]);
  });

  it('removes nothing just because it was sent; only durable outcomes change state', () => {
    const item = envelope();
    let entries = [newOutboxEntry(item, 0)];
    entries = markRetry(entries, [item.commandId], 'network error', 0, () => 1);
    expect(summarizeOutbox(entries).pending).toBe(1);
    entries = applyOutcomes(entries, [
      { status: 'APPLIED', commandId: item.commandId, aggregateVersion: 1, serverSequence: 5 },
    ]);
    expect(summarizeOutbox(entries)).toMatchObject({ pending: 0, acknowledged: 1 });
    expect(pruneAcknowledged(entries, 4)).toHaveLength(1);
    expect(pruneAcknowledged(entries, 5)).toHaveLength(0);
  });

  it('blocks later commands for an aggregate in conflict and never prunes rejections', () => {
    const first = envelope({ deviceSequence: 1, aggregateId: 'c1', aggregateType: 'payment' });
    const second = envelope({ deviceSequence: 2, aggregateId: 'c1', aggregateType: 'payment' });
    let entries = [first, second].map(item => newOutboxEntry(item, 0));
    entries = applyOutcomes(entries, [
      { status: 'CONFLICT', commandId: first.commandId, reason: 'version', currentVersion: 3 },
    ]);
    expect(selectBatch(entries, 0, 10)).toEqual([]);
    const rejected = applyOutcomes(entries, [
      { status: 'REJECTED', commandId: second.commandId, code: 'FORBIDDEN', reason: 'no' },
    ]);
    expect(pruneAcknowledged(rejected, Number.MAX_SAFE_INTEGER)).toHaveLength(2);
  });

  it('manual retry makes pending entries due immediately', () => {
    const item = envelope();
    const entries = markRetry([newOutboxEntry(item, 0)], [item.commandId], 'x', 0, () => 1);
    expect(selectBatch(entries, 1, 10)).toHaveLength(0);
    expect(selectBatch(retryNow(entries, 1), 1, 10)).toHaveLength(1);
  });

  it('backoff is bounded and jittered', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1000 }), fc.double({ min: 0, max: 1 }), (n, r) => {
        const value = backoffMs(n, () => r);
        return value >= 500 && value <= MAX_BACKOFF_MS;
      })
    );
    expect(backoffMs(3, () => Number.NaN)).toBe(4000);
  });
});

describe('three-way merge', () => {
  const fields = ['card', 'classId', 'firstname'];

  it('preserves local edits when the external value did not change', () => {
    const base = { card: 1, classId: 'H21', firstname: 'Jan' };
    const local = { card: 2, classId: 'H21', firstname: 'Jan' };
    const result = threeWayMerge(base, local, base, fields);
    expect(result.merged.card).toBe(2);
    expect(result.protectedFields).toEqual(['card']);
    expect(result.conflicts).toEqual([]);
  });

  it('applies external changes to untouched fields and reports incompatible edits', () => {
    const base = { card: 1, classId: 'H21', firstname: 'Jan' };
    const local = { card: 2, classId: 'H21', firstname: 'Jan' };
    const incoming = { card: 3, classId: 'H35', firstname: 'Jan' };
    const result = threeWayMerge(base, local, incoming, fields);
    expect(result.merged.classId).toBe('H35');
    expect(result.changedFields).toEqual(['classId']);
    expect(result.conflicts).toEqual([{ field: 'card', base: 1, local: 2, incoming: 3 }]);
    expect(result.merged.card).toBe(2);
  });

  it('is idempotent: re-applying identical data changes nothing', () => {
    fc.assert(
      fc.property(
        fc.dictionary(fc.constantFrom(...fields), fc.oneof(fc.integer(), fc.string())),
        record => {
          const result = threeWayMerge(record, record, record, fields);
          return result.changedFields.length === 0 && result.conflicts.length === 0;
        }
      )
    );
  });

  it('never overwrites without a common ancestor', () => {
    const result = threeWayMerge(null, { card: 1 }, { card: 2 }, ['card']);
    expect(result.conflicts).toHaveLength(1);
    expect(result.merged.card).toBe(1);
  });
});

describe('offline grants', () => {
  const grant: OfflineGrant = {
    grantId: 'g1',
    actorId: 7,
    deviceId: 'device-a',
    eventId: 'event-1',
    organizationId: null,
    permissions: ['payments.collect', 'timing.readout'],
    issuedAt: '2026-06-01T06:00:00.000Z',
    expiresAt: '2026-06-02T06:00:00.000Z',
    authorityEpoch: 1,
    signature: 'sig',
  };
  const at = Date.parse('2026-06-01T10:00:00.000Z');

  it('allows granted permissions inside the window only', () => {
    const request = { eventId: 'event-1', deviceId: 'device-a', atMs: at };
    expect(checkGrant(grant, { ...request, permission: 'payments.collect' })).toEqual({ ok: true });
    expect(checkGrant(grant, { ...request, permission: 'results.approve' })).toEqual({
      ok: false,
      reason: 'MISSING_PERMISSION',
    });
    expect(
      checkGrant(grant, {
        ...request,
        permission: 'payments.collect',
        atMs: Date.parse(grant.expiresAt),
      })
    ).toEqual({ ok: false, reason: 'EXPIRED' });
    expect(
      checkGrant(grant, { ...request, eventId: 'other', permission: 'timing.readout' })
    ).toEqual({ ok: false, reason: 'WRONG_EVENT' });
  });

  it('has a permission-order independent canonical payload', () => {
    const { signature: _signature, ...unsigned } = grant;
    const reversed = { ...unsigned, permissions: [...unsigned.permissions].reverse() };
    expect(canonicalGrantPayload(unsigned)).toBe(canonicalGrantPayload(reversed));
  });
});

describe('connection indicator', () => {
  const base: ConnectivityInputs = {
    networkAvailable: true,
    cloud: 'reachable',
    edge: 'not-configured',
    authorization: 'valid',
    storage: 'ok',
    sync: {
      pending: 0,
      conflicts: 0,
      rejected: 0,
      acknowledged: 0,
      oldestPendingRecordedAtMs: null,
      maxAttempts: 0,
    },
    syncInProgress: false,
    lastSyncError: null,
  };

  it('reports synced only when nothing is pending', () => {
    expect(deriveConnectionIndicator(base).fullySynchronized).toBe(true);
    const pending = deriveConnectionIndicator({ ...base, sync: { ...base.sync, pending: 12 } });
    expect(pending.state).toBe('PENDING');
    expect(pending.fullySynchronized).toBe(false);
  });

  it('prioritizes storage failure over everything', () => {
    expect(
      deriveConnectionIndicator({ ...base, storage: 'quota-exceeded', networkAvailable: false })
        .state
    ).toBe('STORAGE_FAILURE');
  });

  it('distinguishes offline, cloud outage and local edge operation', () => {
    expect(
      deriveConnectionIndicator({ ...base, networkAvailable: false, cloud: 'unreachable' }).state
    ).toBe('OFFLINE');
    expect(deriveConnectionIndicator({ ...base, cloud: 'unreachable' }).state).toBe(
      'CLOUD_UNAVAILABLE'
    );
    expect(
      deriveConnectionIndicator({ ...base, cloud: 'unreachable', edge: 'connected' }).state
    ).toBe('EDGE_CONNECTED');
  });

  it('surfaces conflicts', () => {
    expect(deriveConnectionIndicator({ ...base, sync: { ...base.sync, conflicts: 3 } }).state).toBe(
      'CONFLICTS'
    );
  });
});
