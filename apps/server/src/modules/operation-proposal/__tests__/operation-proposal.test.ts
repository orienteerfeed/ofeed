import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/logging.js', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

const pricing = vi.hoisted(() => ({
  fee: 200,
  createCalls: 0,
  cancelCalls: 0,
  fail: null as Error | null,
}));

vi.mock('../../../config/env.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../config/env.js')>();
  return { default: { ...actual.default, MCP_ENABLED: true, MCP_FEATURE_REGISTRATION: true } };
});

vi.mock('../../entry/entry.service.js', () => ({
  priceCurrentEntryOrder: vi.fn(
    async (
      _db: unknown,
      _eventId: string,
      input: { items: Array<{ classId: number; firstname: string; lastname: string }> },
    ) => ({
      event: {
        currency: { iso4217Alpha3: 'CZK' },
        classes: [{ id: 1, name: 'H21' }],
        paymentMethods: [],
        ofeedPaymentAvailable: false,
        bankAccountIban: null,
      },
      pricedItems: input.items.map((item) => ({
        classId: item.classId,
        firstname: item.firstname,
        lastname: item.lastname,
        fee: pricing.fee,
        cardRentalFee: null,
        startTime: null,
      })),
    }),
  ),
  createEntryOrder: vi.fn(async () => {
    pricing.createCalls += 1;
    if (pricing.fail) throw pricing.fail;
    return { id: `entry-${pricing.createCalls}` };
  }),
  entryOrderStatusUpdateForGraphQL: vi.fn(async () => {
    pricing.cancelCalls += 1;
  }),
}));
vi.mock('../../event/event-payment-methods.service.js', () => ({
  availablePaymentMethodsForEvent: () => [{ type: 'QR_PAYMENT', displayName: null }],
}));
vi.mock('../../punch/punch-write.js', () => ({
  eventPunchTransaction: async (
    db: { $transaction: (fn: (tx: unknown) => unknown) => unknown },
    _eventId: string,
    fn: (tx: unknown) => unknown,
  ) => db.$transaction(fn),
}));

import { ConflictError } from '../../../exceptions/index.js';
import { createFakeDb } from '../../connector-oauth/__tests__/fake-db.js';
import { resetMcpPolicyCaches } from '../../mcp/mcp-policy.service.js';
import { createEntryDraft, updateEntryDraft } from '../entry-draft.service.js';
import {
  approveProposal,
  proposeEntryCancellation,
  proposeEntryOrder,
  rejectProposal,
} from '../operation-proposal.service.js';

const session = (userId: number) => ({ isAuthenticated: true, type: 'jwt', userId }) as never;
const delegated = (userId: number) =>
  ({
    isAuthenticated: true,
    type: 'jwt',
    userId,
    delegation: { channel: 'mcp', clientId: 'ofc', grantId: 'g1', scopes: [] },
  }) as never;

const item = { classId: 1, firstname: 'Ada', lastname: 'Runner', birthYear: 1990, card: 8_123_456 };
const content = {
  contact: { email: 'ada@example.test', firstname: 'Ada', lastname: 'Runner' },
  items: [item],
  paymentMethod: 'QR_PAYMENT',
};

async function setup() {
  pricing.fee = 200;
  pricing.createCalls = 0;
  pricing.cancelCalls = 0;
  pricing.fail = null;
  resetMcpPolicyCaches();
  const db = createFakeDb({
    connectorClient: [{ id: 'c1', disabledAt: null }],
    connectorGrant: [{ id: 'g1', userId: 7, clientRowId: 'c1', revokedAt: null }],
    entry: [
      {
        id: 'en1',
        eventId: 'evt1',
        userId: 7,
        status: 'RECEIVED',
        paid: false,
        totalAmount: { toNumber: () => 200 },
        currency: 'CZK',
      },
    ],
  });
  const draft = await createEntryDraft(db as never, {
    userId: 7,
    grantId: 'g1',
    eventId: 'evt1',
    content,
  });
  const origin = { userId: 7, clientRowId: 'c1', grantId: 'g1' };
  return { db, draft, origin };
}

describe('entry order proposals', () => {
  beforeEach(() => vi.clearAllMocks());

  it('creates the entry only after approval from the user session, exactly once', async () => {
    const { db, draft, origin } = await setup();
    const { proposal } = await proposeEntryOrder(db as never, origin, {
      draftId: draft.id,
      idempotencyKey: 'key-0001',
    });
    expect(proposal.status).toBe('PENDING');
    expect(pricing.createCalls).toBe(0);

    await expect(approveProposal(db as never, delegated(7), proposal.id)).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(await approveProposal(db as never, session(7), proposal.id)).toEqual({
      status: 'EXECUTED',
      resultRef: 'entry-1',
    });
    await expect(approveProposal(db as never, session(7), proposal.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(pricing.createCalls).toBe(1);
    expect(db.rows('auditLog').map((row) => row.action)).toEqual([
      'mcp.proposal.create',
      'mcp.proposal.execute',
    ]);
  });

  it('is invisible to other users', async () => {
    const { db, draft, origin } = await setup();
    const { proposal } = await proposeEntryOrder(db as never, origin, {
      draftId: draft.id,
      idempotencyKey: 'key-0002',
    });
    await expect(approveProposal(db as never, session(8), proposal.id)).rejects.toMatchObject({
      name: 'NotFoundError',
    });
    await expect(
      proposeEntryOrder(
        db as never,
        { ...origin, userId: 8 },
        { draftId: draft.id, idempotencyKey: 'key-0003' },
      ),
    ).rejects.toMatchObject({ name: 'NotFoundError' });
  });

  it('invalidates the approval when the price changed since the proposal', async () => {
    const { db, draft, origin } = await setup();
    const { proposal } = await proposeEntryOrder(db as never, origin, {
      draftId: draft.id,
      idempotencyKey: 'key-0004',
    });
    pricing.fee = 260; // late-entry surcharge kicked in
    expect(await approveProposal(db as never, session(7), proposal.id)).toEqual({
      status: 'INVALIDATED',
      errorCode: 'PRICE_CHANGED',
    });
    expect(pricing.createCalls).toBe(0);
  });

  it('refuses to execute after the connection was revoked or the proposal expired', async () => {
    const { db, draft, origin } = await setup();
    const { proposal } = await proposeEntryOrder(db as never, origin, {
      draftId: draft.id,
      idempotencyKey: 'key-0005',
    });
    db.rows('connectorGrant')[0]!.revokedAt = new Date();
    expect(await approveProposal(db as never, session(7), proposal.id)).toMatchObject({
      status: 'INVALIDATED',
      errorCode: 'GRANT_REVOKED',
    });

    const second = await setup();
    const { proposal: late } = await proposeEntryOrder(second.db as never, second.origin, {
      draftId: second.draft.id,
      idempotencyKey: 'key-0006',
    });
    const future = new Date(Date.now() + 16 * 60_000);
    expect(await approveProposal(second.db as never, session(7), late.id, future)).toMatchObject({
      status: 'EXPIRED',
    });
    expect(pricing.createCalls).toBe(0);
  });

  it('replays the same idempotency key and rejects its reuse for different content', async () => {
    const { db, draft, origin } = await setup();
    const first = await proposeEntryOrder(db as never, origin, {
      draftId: draft.id,
      idempotencyKey: 'key-0007',
    });
    const again = await proposeEntryOrder(db as never, origin, {
      draftId: draft.id,
      idempotencyKey: 'key-0007',
    });
    expect(again.replayed).toBe(true);
    expect(again.proposal.id).toBe(first.proposal.id);
    await updateEntryDraft(db as never, {
      userId: 7,
      draftId: draft.id,
      expectedVersion: 1,
      content: { ...content, items: [{ ...item, firstname: 'Bea' }] },
    });
    await expect(
      proposeEntryOrder(db as never, origin, { draftId: draft.id, idempotencyKey: 'key-0007' }),
    ).rejects.toMatchObject({ errorCode: 'IDEMPOTENCY_KEY_REUSED' });
  });

  it('rejects stale draft versions', async () => {
    const { db, draft } = await setup();
    await updateEntryDraft(db as never, {
      userId: 7,
      draftId: draft.id,
      expectedVersion: 1,
      content,
    });
    await expect(
      updateEntryDraft(db as never, { userId: 7, draftId: draft.id, expectedVersion: 1, content }),
    ).rejects.toMatchObject({ errorCode: 'STALE_VERSION' });
  });

  it('records a failed execution without creating anything twice', async () => {
    const { db, draft, origin } = await setup();
    const { proposal } = await proposeEntryOrder(db as never, origin, {
      draftId: draft.id,
      idempotencyKey: 'key-0008',
    });
    pricing.fail = new ConflictError('Class H21 is full.', 'CLASS_FULL');
    expect(await approveProposal(db as never, session(7), proposal.id)).toEqual({
      status: 'FAILED',
      errorCode: 'CLASS_FULL',
    });
    await expect(approveProposal(db as never, session(7), proposal.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it('a rejected proposal can no longer be approved', async () => {
    const { db, draft, origin } = await setup();
    const { proposal } = await proposeEntryOrder(db as never, origin, {
      draftId: draft.id,
      idempotencyKey: 'key-0009',
    });
    expect(await rejectProposal(db as never, session(7), proposal.id)).toMatchObject({
      status: 'REJECTED',
    });
    await expect(approveProposal(db as never, session(7), proposal.id)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });
});

describe('cancellation proposals', () => {
  it('only for the user’s own open orders, executed once after approval', async () => {
    const { db, origin } = await setup();
    await expect(
      proposeEntryCancellation(
        db as never,
        { ...origin, userId: 8 },
        { entryId: 'en1', idempotencyKey: 'cancel-01' },
      ),
    ).rejects.toMatchObject({ name: 'NotFoundError' });
    const { proposal } = await proposeEntryCancellation(db as never, origin, {
      entryId: 'en1',
      idempotencyKey: 'cancel-01',
    });
    expect(pricing.cancelCalls).toBe(0);
    expect(await approveProposal(db as never, session(7), proposal.id)).toEqual({
      status: 'EXECUTED',
      resultRef: 'en1',
    });
    expect(pricing.cancelCalls).toBe(1);
  });
});

describe('admin blocks and stale data at approval time', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ['the kill switch', 'mcpSettings', { id: 1, enabled: false }],
    ['read-only mode', 'mcpSettings', { id: 1, enabled: true, readOnly: true }],
    ['a suspended user', 'mcpUserPolicy', { userId: 7, suspendedAt: new Date() }],
    ['a disabled application', 'connectorClient', { id: 'c1', disabledAt: new Date() }],
  ])('does not execute a prepared order after %s', async (_name, table, row) => {
    const { db, draft, origin } = await setup();
    const { proposal } = await proposeEntryOrder(db as never, origin, {
      draftId: draft.id,
      idempotencyKey: 'key-block',
    });
    const full = {
      writesEnabled: true,
      registrationEnabled: true,
      organizerWritesEnabled: true,
      analyticsEnabled: true,
      readOnly: false,
      limits: null,
      retention: null,
      limitOverrides: null,
      ...row,
    };
    const blocked = createFakeDb({
      connectorClient: db.rows('connectorClient'),
      connectorGrant: db.rows('connectorGrant'),
      mcpOperationProposal: db.rows('mcpOperationProposal'),
      [table]: [full],
    });
    resetMcpPolicyCaches();

    expect(await approveProposal(blocked as never, session(7), proposal.id)).toEqual({
      status: 'INVALIDATED',
      errorCode: 'CONNECTOR_UNAVAILABLE',
    });
    expect(pricing.createCalls).toBe(0);
  });

  it('does not cancel an order that was paid after the request was prepared', async () => {
    const { db, origin } = await setup();
    const { proposal } = await proposeEntryCancellation(db as never, origin, {
      entryId: 'en1',
      idempotencyKey: 'key-cancel-paid',
    });
    db.rows('entry')[0]!.paid = true;

    expect(await approveProposal(db as never, session(7), proposal.id)).toEqual({
      status: 'INVALIDATED',
      errorCode: 'ENTRY_CHANGED',
    });
    expect(pricing.cancelCalls).toBe(0);
  });

  it('reports an expired proposal as expired when the same key is retried', async () => {
    const { db, draft, origin } = await setup();
    const input = { draftId: draft.id, idempotencyKey: 'key-retry' };
    const first = await proposeEntryOrder(db as never, origin, input);
    const later = new Date(first.proposal.expiresAt.getTime() + 1000);

    const retried = await proposeEntryOrder(db as never, origin, input, later);

    expect(retried.proposal.status).toBe('EXPIRED');
  });
});
