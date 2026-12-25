import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import app from '../../../app.js';
import { encodeBase64, encrypt } from '../../../lib/crypto/encryption.js';
import { signAccessToken } from '../../auth/access-token.js';

const db = vi.hoisted(() => ({
  event: { findUnique: vi.fn() },
  eventPassword: { findUnique: vi.fn() },
  user: { findFirst: vi.fn(), findUnique: vi.fn() },
  protocol: { findFirst: vi.fn(), updateMany: vi.fn() },
}));

vi.mock('../../../utils/context.js', () => ({ default: db }));

const owner = 7;
const admin = 8;
const otherUser = 9;
const eventId = 'event-1';
const jwt = (id: number) => 'Bearer ' + signAccessToken(id, randomUUID());
const basic = 'Basic ' + Buffer.from(eventId + ':fixture-password').toString('base64');
const integration = { processedByType: 'INTEGRATION', processedBySource: 'quickevent' };

function patch(
  body: string | undefined,
  authorization = jwt(owner),
  event = eventId,
  protocol = '42',
) {
  return app.request(`/rest/v1/events/${event}/changelog/${protocol}/processed`, {
    method: 'PATCH',
    headers: {
      ...(authorization ? { Authorization: authorization } : {}),
      'Content-Type': 'application/json',
    },
    body,
  });
}

function update(fields: object, authorization?: string, event?: string, protocol?: string) {
  return patch(JSON.stringify(fields), authorization, event, protocol);
}

describe('REST changelog processing', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    let record: Record<string, unknown> = {
      id: 42,
      eventId,
      processed: false,
      processedAt: null,
      processedByType: null,
      processedBySource: null,
      processedByUserId: null,
    };
    db.event.findUnique.mockImplementation(async ({ where }) =>
      ['event-1', 'event-2'].includes(where.id) ? { id: where.id, members: [{ userId: owner }] } : null,
    );
    db.eventPassword.findUnique.mockResolvedValue({
      password: encodeBase64(encrypt('fixture-password')),
      expiresAt: new Date(Date.now() + 60_000),
    });
    db.user.findFirst.mockImplementation(async ({ where }) => ({ id: where.id }));
    db.user.findUnique.mockImplementation(async ({ where }) => ({
      role: where.id === admin ? 'ADMIN' : 'USER',
    }));
    db.protocol.findFirst.mockImplementation(async ({ where, select }) => {
      if (record.eventId !== where.eventId || record.id !== where.id) return null;
      const user = { id: record.processedByUserId, firstname: 'Event', lastname: 'Owner' };
      return Object.fromEntries(
        Object.keys(select).map((field) => [
          field,
          field === 'processedByUser' ? (user.id ? user : null) : record[field],
        ]),
      );
    });
    db.protocol.updateMany.mockImplementation(async ({ where, data }) => {
      if (!Object.entries(where).every(([key, value]) => record[key] === value)) {
        return { count: 0 };
      }
      record = { ...record, ...data };
      return { count: 1 };
    });
  });

  it.each(['INTEGRATION', 'SYSTEM'])('accepts explicit %s via event Basic', async (type) => {
    const first = await update(
      { ...integration, processedByType: type, processedBySource: ' qe ' },
      basic,
    );
    expect(first.status).toBe(200);
    const result = await first.json();
    expect(result).toMatchObject({
      code: 200,
      error: false,
      results: {
        data: {
          id: 42,
          processed: true,
          processedAt: expect.any(String),
          processedByType: type,
          processedBySource: 'qe',
          processedByUser: null,
        },
      },
    });

    const retry = await update({ ...integration, processedBySource: 'different' }, jwt(admin));
    expect(retry.status).toBe(200);
    expect((await retry.json()).results.data).toEqual(result.results.data);
    expect(db.protocol.updateMany).toHaveBeenCalledTimes(1);

    const revert = await update({ processed: false });
    expect(revert.status).toBe(409);
    expect(db.protocol.updateMany).toHaveBeenCalledTimes(1);
  });

  it('uses the same persisted processing state in GraphQL and REST', async () => {
    const response = await app.request('/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: jwt(owner) },
      body: JSON.stringify({
        query: `mutation {
          markChangelogProcessed(eventId: "event-1", protocolId: 42, processedBySource: "graphql") {
            id processed processedAt processedByType processedBySource
          }
        }`,
      }),
    });
    expect(response.status).toBe(200);
    const gql = await response.json();
    expect(gql.errors).toBeUndefined();
    expect(gql.data.markChangelogProcessed).toMatchObject({
      id: 42,
      processed: true,
      processedByType: 'INTEGRATION',
      processedBySource: 'graphql',
    });

    const retry = await update(integration);
    expect(retry.status).toBe(200);
    const { processedAt, ...graphQLState } = gql.data.markChangelogProcessed;
    const restState = (await retry.json()).results.data;
    expect(restState).toMatchObject({ ...graphQLState, processedByUser: null });
    // The existing GraphQL scalar formats timestamps to seconds; REST also serializes milliseconds.
    expect(Math.floor(Date.parse(restState.processedAt) / 1000)).toBe(
      Date.parse(processedAt) / 1000,
    );
    expect(db.protocol.updateMany).toHaveBeenCalledTimes(1);
  });

  it('preserves the first attribution through concurrent acknowledgements', async () => {
    const [a, b] = await Promise.all([
      update({ ...integration, processedBySource: 'client-a' }),
      update({ ...integration, processedBySource: 'client-b' }),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    const first = await a.json();
    expect(['client-a', 'client-b']).toContain(first.results.data.processedBySource);
    expect((await b.json()).results.data).toEqual(first.results.data);
  });

  it('preserves the existing UI mark and undo request', async () => {
    const marked = await patch(undefined);
    expect(marked.status).toBe(200);
    expect((await marked.json()).results.data).toMatchObject({
      processed: true,
      processedByType: 'USER',
      processedBySource: 'ofeed-ui',
      processedByUser: { id: owner },
    });

    const reverted = await update({ processed: false });
    expect(reverted.status).toBe(200);
    expect((await reverted.json()).results.data).toMatchObject({
      processed: false,
      processedAt: null,
      processedByType: null,
      processedBySource: null,
      processedByUser: null,
    });
  });

  it('checks caller and event scope before changing the protocol', async () => {
    expect((await update(integration, '')).status).toBe(401);
    expect((await update(integration, jwt(otherUser))).status).toBe(403);
    expect((await update(integration, basic, 'event-2')).status).toBe(401);
    for (const [event, id] of [
      ['missing-event', '42'],
      ['event-2', '42'],
      [eventId, '99'],
    ]) {
      const result = await update(integration, jwt(admin), event, id);
      expect(result.status).toBe(404);
      expect(await result.json()).toMatchObject({ code: 404, error: true });
    }
    expect(db.protocol.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    '{"processed":',
    'null',
    '[]',
    '{"processed":"true"}',
    '{"processedByType":"INTEGRATION"}',
    '{"processedByType":"SYSTEM","processedBySource":" "}',
    JSON.stringify({ ...integration, processedBySource: 'a'.repeat(129) }),
  ])('returns 422 for invalid JSON or fields (%s)', async (body) => {
    expect((await patch(body)).status).toBe(422);
    expect(db.protocol.updateMany).not.toHaveBeenCalled();
  });

  it.each(['0', '-1', '1.5', '4294967296'])('rejects invalid protocol ID %s', async (id) => {
    expect((await update(integration, undefined, eventId, id)).status).toBe(422);
    expect(db.protocol.findFirst).not.toHaveBeenCalled();
  });
});
