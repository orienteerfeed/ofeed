import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';

import { schema } from '../../../graphql/schema.js';
import { createEntryOrderAccessToken } from '../entry-public-access.js';

const require = createRequire(import.meta.url);
const pothosRequire = createRequire(require.resolve('@pothos/core'));
const { graphql } = pothosRequire('graphql') as typeof import('graphql');

describe('entry detail QR payment account formats', () => {
  it.each([
    ['2201340123/2010', 'CZ8020100000002201340123', 250],
    ['19-2000145399/0800', 'CZ6508000000192000145399', 250],
    ['CZ8020100000002201340123', 'CZ8020100000002201340123', 250],
    ['2201340124/2010', null, 250],
    ['CZ8020100000002201340123', null, 0],
  ])(
    'returns safe QR instructions for stored account %s and total %s',
    async (account, iban, total) => {
      const entryId = 'entry-1';
      const entry = {
        id: entryId,
        eventId: 'event-1',
        paymentMethod: 'QR_PAYMENT',
        totalAmount: { toNumber: () => total },
        currency: 'CZK',
        paymentReference: '1234',
        contactFirstname: 'Test',
        contactLastname: 'Runner',
        event: { bankAccountIban: account, bankAccountName: 'Club' },
      };
      const result = await graphql({
        schema,
        source: `query EntryQr($entryId: String!, $access: String!) {
        entryOrderById(entryId: $entryId, accessToken: $access) {
          id qrPayment { bankAccountIban payload }
        }
      }`,
        variableValues: {
          entryId,
          access: createEntryOrderAccessToken(entryId, new Date(Date.now() + 60_000)),
        },
        contextValue: { prisma: { entry: { findUnique: vi.fn().mockResolvedValue(entry) } } },
      });
      expect(result.errors).toBeUndefined();
      expect(result.data).toEqual({
        entryOrderById: {
          id: entryId,
          qrPayment: iban
            ? { bankAccountIban: iban, payload: expect.stringContaining(`*ACC:${iban}*`) }
            : null,
        },
      });
    },
  );
});

describe('entry adjustment reason visibility', () => {
  it.each([
    [null, 'USER', 1, null],
    [2, 'USER', 1, null],
    [1, 'USER', 1, 'Internal reason'],
    [2, 'ADMIN', 1, 'Internal reason'],
  ])(
    'checks staff access independently of the public token (%s, %s)',
    async (userId, role, authorId, reason) => {
      const result = await graphql({
        schema,
        source: `query($access: String!) {
        entryOrderById(entryId: "entry-1", accessToken: $access) {
          id priceAdjustmentReason
        }
      }`,
        variableValues: {
          access: createEntryOrderAccessToken('entry-1', new Date(Date.now() + 60_000)),
        },
        contextValue: {
          auth: userId === null ? undefined : { isAuthenticated: true, type: 'jwt', userId },
          prisma: {
            entry: {
              findUnique: vi.fn().mockResolvedValue({
                id: 'entry-1',
                eventId: 'event-1',
                priceAdjustmentReason: 'Internal reason',
              }),
            },
            event: { findUnique: vi.fn().mockResolvedValue({ members: [{ userId: authorId }] }) },
            user: { findUnique: vi.fn().mockResolvedValue({ role }) },
          },
        },
      });
      expect(result.errors).toBeUndefined();
      expect(result.data).toEqual({
        entryOrderById: { id: 'entry-1', priceAdjustmentReason: reason },
      });
    },
  );
});
