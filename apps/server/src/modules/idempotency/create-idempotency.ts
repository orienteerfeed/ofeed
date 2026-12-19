import { createHash } from 'node:crypto';
import type { Context } from 'hono';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import { ConflictError } from '../../exceptions/index.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { eventPunchTransaction } from '../punch/punch-write.js';
import { error, validation } from '../../utils/responseApi.js';

export type CreateTransaction = {
  tx: Prisma.TransactionClient;
  afterCommit: Array<() => void | Promise<void>>;
};

type Identity = {
  eventId: string;
  userId: number | null;
  operation: string;
  body: unknown;
};

function canonical(value: unknown): unknown {
  if (value instanceof Date) return value.toJSON();
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => [key, canonical(item)]),
    );
  }
  return value;
}

const digest = (value: unknown) =>
  createHash('sha256')
    .update(JSON.stringify(canonical(value)))
    .digest('hex');

class FailedCreate extends Error {
  constructor(readonly response: Response) {
    super('Create failed; roll back the transaction');
  }
}

/** Call after validation and authorization, before any mutation of the input. */
export async function idempotentCreate(
  c: Context,
  prisma: AppPrismaClient,
  identity: Identity,
  action: (transaction?: CreateTransaction) => Promise<Response>,
): Promise<Response> {
  const key = c.req.header('Idempotency-Key');
  if (key === undefined) return action();
  if (!/^[\x21-\x7e]{1,255}$/.test(key)) {
    return c.json(
      validation('Idempotency-Key must contain 1–255 visible ASCII characters.', 422),
      422,
    );
  }

  const { eventId, userId, operation, body } = identity;
  const id = digest([eventId, userId, operation, key]);
  const requestHash = digest(body);
  let effects: CreateTransaction['afterCommit'] = [];
  let response: Response;
  try {
    response = await eventPunchTransaction(prisma, eventId, async (tx) => {
      // Reset effects on transaction retry. Never publish uncommitted work.
      const transaction: CreateTransaction = { tx, afterCommit: [] };
      effects = transaction.afterCommit;
      const now = new Date();
      await tx.idempotencyResponse.deleteMany({ where: { eventId, expiresAt: { lte: now } } });
      const stored = await tx.idempotencyResponse.findUnique({ where: { id } });
      if (stored) {
        if (stored.requestHash !== requestHash) {
          return c.json(
            error('Idempotency-Key was already used with a different request body.', 409),
            409,
          );
        }
        return new Response(stored.body, {
          status: stored.status,
          headers: { 'content-type': stored.contentType },
        });
      }
      const result = await action(transaction);
      if (!result.ok) throw new FailedCreate(result);
      await tx.idempotencyResponse.create({
        data: {
          id,
          eventId,
          requestHash,
          status: result.status,
          contentType: result.headers.get('content-type') ?? 'application/json',
          body: await result.clone().text(),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });
      return result;
    });
  } catch (err) {
    if (err instanceof FailedCreate) return err.response;
    throw err;
  }
  for (const effect of effects) {
    try {
      await effect();
    } catch (err) {
      // The write and response are committed; delivery failure cannot undo them.
      console.error('Create post-commit notification failed', err);
    }
  }
  return response;
}

/**
 * Transport-independent variant for callers that already hold the event
 * transaction: returns the stored result of the same request, or runs `action`
 * and stores its JSON result for 24 hours. A failed action rolls back with the
 * caller's transaction and stores nothing. Keep personal data out of results.
 */
export async function idempotentResult<T>(
  tx: Prisma.TransactionClient,
  identity: Identity & { key: string },
  parse: (stored: unknown) => T,
  action: () => Promise<T>,
): Promise<T> {
  const { eventId, userId, operation, key, body } = identity;
  const id = digest([eventId, userId, operation, key]);
  const requestHash = digest(body);
  const now = new Date();
  await tx.idempotencyResponse.deleteMany({ where: { eventId, expiresAt: { lte: now } } });
  const stored = await tx.idempotencyResponse.findUnique({ where: { id } });
  if (stored) {
    if (stored.requestHash !== requestHash) {
      throw new ConflictError(
        'The request id was already used with different data.',
        'REQUEST_ID_REUSED',
      );
    }
    return parse(JSON.parse(stored.body));
  }
  const result = await action();
  await tx.idempotencyResponse.create({
    data: {
      id,
      eventId,
      requestHash,
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(result),
      expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
    },
  });
  return result;
}

const isUniqueViolation = (err: unknown): boolean =>
  typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002';

const replay = (stored: { status: number; contentType: string; body: string }) =>
  new Response(stored.body, {
    status: stored.status,
    headers: { 'content-type': stored.contentType },
  });

/**
 * Creates an event and everything that belongs to it in one transaction.
 * With an `Idempotency-Key` header the response is stored with the new event
 * for 24 hours, so a retry after a lost response replays it instead of
 * creating a second event (ADR 0005). The key is scoped by user; reusing it
 * with a different body is `409`. A concurrent request with the same key
 * fails on the stored response's primary key, rolls back its own event and
 * replays the winner's response. Call after validation and authentication.
 */
export async function idempotentEventCreate(
  c: Context,
  prisma: AppPrismaClient,
  identity: { userId: number; body: unknown },
  action: (tx: Prisma.TransactionClient) => Promise<{ eventId: string; response: Response }>,
): Promise<Response> {
  const key = c.req.header('Idempotency-Key');
  if (key !== undefined && !/^[\x21-\x7e]{1,255}$/.test(key)) {
    return c.json(
      validation('Idempotency-Key must contain 1–255 visible ASCII characters.', 422),
      422,
    );
  }
  const stored =
    key === undefined
      ? null
      : { id: digest(['event.create', identity.userId, key]), requestHash: digest(identity.body) };

  const create = async (): Promise<Response> => {
    try {
      return await prisma.$transaction(async (tx) => {
        const { eventId, response } = await action(tx);
        if (!response.ok) throw new FailedCreate(response);
        if (stored) {
          await tx.idempotencyResponse.create({
            data: {
              id: stored.id,
              eventId,
              requestHash: stored.requestHash,
              status: response.status,
              contentType: response.headers.get('content-type') ?? 'application/json',
              body: await response.clone().text(),
              expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            },
          });
        }
        return response;
      });
    } catch (err) {
      if (err instanceof FailedCreate) return err.response;
      throw err;
    }
  };
  if (!stored) return create();

  const storedResponse = async (): Promise<Response | null> => {
    const row = await prisma.idempotencyResponse.findFirst({
      where: { id: stored.id, expiresAt: { gt: new Date() } },
    });
    if (!row) return null;
    if (row.requestHash !== stored.requestHash) {
      return c.json(
        error('Idempotency-Key was already used with a different request body.', 409),
        409,
      );
    }
    return replay(row);
  };
  const earlier = await storedResponse();
  if (earlier) return earlier;
  // An expired response of the same key would block the new one.
  await prisma.idempotencyResponse.deleteMany({
    where: { id: stored.id, expiresAt: { lte: new Date() } },
  });
  try {
    return await create();
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const winner = await storedResponse();
    if (winner) return winner;
    throw err;
  }
}
