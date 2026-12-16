import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { FieldRecord } from '../sync/merge.js';
import {
  planExternalSync,
  SyncPlanError,
  type IncomingRecord,
  type LocalSyncRecord,
  type SyncMode,
  type SyncPlan,
  type SyncPlanInput,
} from './planner.js';

const FIELDS = ['firstname', 'lastname', 'classId', 'card', 'startTime'] as const;

type Local = LocalSyncRecord<number>;

const linked = (
  localId: number,
  externalId: string,
  fields: FieldRecord,
  baseline: FieldRecord | null = fields,
  extra: Partial<Local> = {}
): Local => ({
  localId,
  externalId,
  fields,
  baseline,
  archived: false,
  protections: [],
  ...extra,
});

const runner = (externalId: string, fields: FieldRecord): IncomingRecord => ({
  externalId,
  fields,
});

const jana = {
  firstname: 'Jana',
  lastname: 'Nováková',
  classId: 'D21',
  card: 8001,
  startTime: null,
};

function plan(
  input: Partial<SyncPlanInput<number>> & Pick<SyncPlanInput<number>, 'incoming' | 'local'>
) {
  return planExternalSync<number>({
    mode: 'FULL',
    fields: FIELDS,
    policies: { startTime: 'FILL_EMPTY' },
    responseComplete: true,
    ...input,
  });
}

describe('planExternalSync: identity and creation', () => {
  it('creates records that have no local link and never matches by name', () => {
    const result = plan({
      incoming: [runner('oris:1', jana)],
      // Same name, but created locally: not linked, not matched, not archived.
      local: [{ ...linked(5, 'x', jana), externalId: null }],
    });
    expect(result.creates).toEqual([{ externalId: 'oris:1', fields: jana, baseline: jana }]);
    expect(result.summary).toMatchObject({ create: 1, update: 0, archive: 0 });
  });

  it('treats a class change as an update, not a duplicate', () => {
    const result = plan({
      incoming: [runner('oris:1', { ...jana, classId: 'D35' })],
      local: [linked(5, 'oris:1', jana)],
    });
    expect(result.creates).toHaveLength(0);
    expect(result.updates).toEqual([
      expect.objectContaining({
        localId: 5,
        changes: [{ field: 'classId', from: 'D21', to: 'D35' }],
        restore: false,
      }),
    ]);
  });

  it('rejects invalid provider data and inconsistent links as a whole', () => {
    expect(() => plan({ incoming: [runner('a', jana), runner('a', jana)], local: [] })).toThrow(
      expect.objectContaining({ code: 'DUPLICATE_INCOMING_ID' })
    );
    expect(() => plan({ incoming: [runner('  ', jana)], local: [] })).toThrow(SyncPlanError);
    expect(() =>
      plan({ incoming: [], local: [linked(1, 'a', jana), linked(2, 'a', jana)] })
    ).toThrow(expect.objectContaining({ code: 'DUPLICATE_LOCAL_ID' }));
  });
});

describe('planExternalSync: three-way comparison', () => {
  it('keeps a local change when the provider value did not change', () => {
    const result = plan({
      incoming: [runner('oris:1', jana)],
      local: [linked(5, 'oris:1', { ...jana, card: 9002 }, jana)],
    });
    expect(result.updates).toHaveLength(0);
    expect(result.unchanged).toEqual([
      expect.objectContaining({ localId: 5, protectedFields: ['card'], baselineChanged: false }),
    ]);
  });

  it('reports a conflict when both sides changed a field differently', () => {
    const result = plan({
      incoming: [runner('oris:1', { ...jana, card: 7003, lastname: 'Nová' })],
      local: [linked(5, 'oris:1', { ...jana, card: 9002 }, jana)],
    });
    expect(result.conflicts).toEqual([
      {
        localId: 5,
        externalId: 'oris:1',
        conflicts: [{ field: 'card', base: 8001, local: 9002, incoming: 7003 }],
      },
    ]);
    // The non-conflicting change still applies; the conflict field keeps its
    // old baseline so it is raised again until resolved.
    expect(result.updates[0]?.changes).toEqual([
      { field: 'lastname', from: 'Nováková', to: 'Nová' },
    ]);
    expect(result.updates[0]?.baseline).toMatchObject({ card: 8001, lastname: 'Nová' });
  });

  it('never overwrites silently when there is no baseline', () => {
    const result = plan({
      incoming: [runner('oris:1', { ...jana, card: 7003 })],
      local: [linked(5, 'oris:1', jana, null)],
    });
    expect(result.conflicts[0]?.conflicts).toEqual([
      { field: 'card', base: null, local: 8001, incoming: 7003 },
    ]);
  });

  it('applies explicit conflict resolutions', () => {
    const input = {
      incoming: [runner('oris:1', { ...jana, card: 7003 })],
      local: [linked(5, 'oris:1', { ...jana, card: 9002 }, jana)],
    };
    const takeIncoming = plan({
      ...input,
      resolutions: [{ externalId: 'oris:1', field: 'card', choose: 'INCOMING' }],
    });
    expect(takeIncoming.conflicts).toHaveLength(0);
    expect(takeIncoming.updates[0]?.changes).toEqual([{ field: 'card', from: 9002, to: 7003 }]);

    const keepLocal = plan({
      ...input,
      resolutions: [{ externalId: 'oris:1', field: 'card', choose: 'LOCAL' }],
    });
    expect(keepLocal.conflicts).toHaveLength(0);
    expect(keepLocal.updates).toHaveLength(0);
    expect(keepLocal.unchanged[0]).toMatchObject({
      baselineChanged: true,
      baseline: { card: 7003 },
    });

    expect(() =>
      plan({
        ...input,
        resolutions: [{ externalId: 'oris:1', field: 'lastname', choose: 'LOCAL' }],
      })
    ).toThrow(expect.objectContaining({ code: 'UNKNOWN_RESOLUTION' }));
  });

  it('fills an empty start time but never resets an assigned one', () => {
    const fill = plan({
      incoming: [runner('oris:1', { ...jana, startTime: '10:42:00' })],
      local: [linked(5, 'oris:1', jana)],
    });
    expect(fill.updates[0]?.changes).toEqual([{ field: 'startTime', from: null, to: '10:42:00' }]);

    const keep = plan({
      incoming: [runner('oris:1', { ...jana, startTime: '11:00:00' })],
      local: [
        linked(5, 'oris:1', { ...jana, startTime: '10:42:00' }, { ...jana, startTime: '10:42:00' }),
      ],
    });
    expect(keep.updates).toHaveLength(0);
    expect(keep.conflicts).toHaveLength(0);
  });
});

describe('planExternalSync: modes', () => {
  const scenario = {
    incoming: [runner('new', jana), runner('changed', { ...jana, card: 7003 })],
    local: [linked(1, 'changed', jana), linked(2, 'gone', jana)],
  };
  const summary = (mode: SyncMode) => plan({ ...scenario, mode }).summary;

  it('CREATE_ONLY creates and reports the rest as skipped', () => {
    expect(summary('CREATE_ONLY')).toMatchObject({ create: 1, update: 0, archive: 0, skipped: 2 });
    expect(plan({ ...scenario, mode: 'CREATE_ONLY' }).skipped).toEqual([
      {
        localId: 1,
        externalId: 'changed',
        wouldUpdate: true,
        wouldArchive: false,
        conflictCount: 0,
      },
      { localId: 2, externalId: 'gone', wouldUpdate: false, wouldArchive: true, conflictCount: 0 },
    ]);
  });

  it('CREATE_AND_UPDATE never archives', () => {
    expect(summary('CREATE_AND_UPDATE')).toMatchObject({
      create: 1,
      update: 1,
      archive: 0,
      skipped: 1,
    });
  });

  it('CREATE_AND_ARCHIVE never overwrites existing records', () => {
    expect(summary('CREATE_AND_ARCHIVE')).toMatchObject({
      create: 1,
      update: 0,
      archive: 1,
      skipped: 1,
    });
  });

  it('FULL creates, updates and archives', () => {
    expect(summary('FULL')).toMatchObject({ create: 1, update: 1, archive: 1, skipped: 0 });
  });

  it('restores an archived record that is back at the provider', () => {
    const result = plan({
      incoming: [runner('oris:1', jana)],
      local: [linked(5, 'oris:1', jana, jana, { archived: true })],
    });
    expect(result.updates).toEqual([expect.objectContaining({ restore: true, changes: [] })]);
    expect(
      plan({
        incoming: [runner('oris:1', jana)],
        local: [linked(5, 'oris:1', jana, jana, { archived: true })],
        mode: 'CREATE_ONLY',
      }).updates
    ).toHaveLength(0);
  });
});

describe('planExternalSync: archival guard', () => {
  it('does not archive after an incomplete or empty response', () => {
    const local = [linked(2, 'gone', jana)];
    expect(
      plan({ incoming: [runner('x', jana)], local, responseComplete: false }).blockedArchives
    ).toEqual([{ localId: 2, externalId: 'gone', reason: 'INCOMPLETE_RESPONSE', protections: [] }]);
    expect(plan({ incoming: [], local }).blockedArchives[0]?.reason).toBe('EMPTY_RESPONSE');
  });

  it('protects records with payments, start times, readouts or results', () => {
    const result = plan({
      incoming: [runner('x', jana)],
      local: [linked(2, 'gone', jana, jana, { protections: ['PAYMENTS', 'READOUTS'] })],
    });
    expect(result.archives).toHaveLength(0);
    expect(result.blockedArchives).toEqual([
      {
        localId: 2,
        externalId: 'gone',
        reason: 'PROTECTED',
        protections: ['PAYMENTS', 'READOUTS'],
      },
    ]);
  });

  it('ignores records already archived', () => {
    const result = plan({
      incoming: [runner('x', jana)],
      local: [linked(2, 'gone', jana, jana, { archived: true })],
    });
    expect(result.archives).toHaveLength(0);
    expect(result.blockedArchives).toHaveLength(0);
  });
});

/** Applies a plan to in-memory local state, as the server does in a transaction. */
function apply(local: Local[], result: SyncPlan<number>): Local[] {
  const byId = new Map(local.map(record => [record.localId, { ...record }]));
  let nextId = Math.max(0, ...local.map(record => record.localId)) + 1;
  for (const update of result.updates) {
    const record = byId.get(update.localId)!;
    const fields = { ...record.fields };
    for (const change of update.changes) fields[change.field] = change.to;
    byId.set(update.localId, { ...record, fields, baseline: update.baseline, archived: false });
  }
  for (const unchanged of result.unchanged) {
    const record = byId.get(unchanged.localId)!;
    byId.set(unchanged.localId, { ...record, baseline: unchanged.baseline });
  }
  for (const archive of result.archives) {
    byId.set(archive.localId, { ...byId.get(archive.localId)!, archived: true });
  }
  for (const create of result.creates) {
    const localId = nextId++;
    byId.set(localId, linked(localId, create.externalId, create.fields, create.baseline));
  }
  return [...byId.values()];
}

describe('planExternalSync: idempotency', () => {
  const value = fc.oneof(
    fc.constant(null),
    fc.constantFrom('A', 'B', 'C'),
    fc.integer({ min: 1, max: 3 })
  );
  const fields = fc.record({
    firstname: value,
    lastname: value,
    classId: value,
    card: value,
    startTime: value,
  });
  const ids = fc.uniqueArray(fc.constantFrom('e1', 'e2', 'e3', 'e4', 'e5'), { maxLength: 5 });

  it('a repeated synchronization of identical data changes nothing', () => {
    fc.assert(
      fc.property(
        ids,
        ids,
        fc.array(fields, { minLength: 10, maxLength: 10 }),
        fc.array(fields, { minLength: 10, maxLength: 10 }),
        fc.constantFrom<SyncMode>('CREATE_ONLY', 'CREATE_AND_UPDATE', 'CREATE_AND_ARCHIVE', 'FULL'),
        (incomingIds, localIds, incomingFields, localFields, mode) => {
          const incoming = incomingIds.map((id, index) => runner(id, incomingFields[index]!));
          const local = localIds.map((id, index) =>
            linked(index + 1, id, localFields[index]!, localFields[(index + 3) % 10]!)
          );
          const first = plan({ incoming, local, mode });
          const after = apply(local, first);
          const second = plan({ incoming, local: after, mode });
          expect(second.creates).toHaveLength(0);
          expect(second.updates).toHaveLength(0);
          expect(second.archives).toHaveLength(0);
          // Open conflicts and mode-skipped records stay visible, nothing else moves.
          expect(second.conflicts).toEqual(first.conflicts);
          expect(after.length).toBe(local.length + first.creates.length);
        }
      ),
      { numRuns: 300 }
    );
  });
});
