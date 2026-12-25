import { describe, expect, it, vi } from 'vitest';

import { GraphQLError } from 'graphql';

import { maskGraphQLError, yoga } from '../http.js';
import prisma from '../../utils/context.js';

describe('GraphQL HTTP authentication', () => {
  it('returns UNAUTHENTICATED for payment updates without a token, even for a missing order', async () => {
    const lookup = vi.spyOn(prisma.entry, 'findUnique');
    try {
      const response = await yoga.fetch(
        new Request('http://localhost/graphql', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            query: 'mutation { entryOrderPaidUpdate(entryId: "missing", paid: true) { id } }',
          }),
        }),
      );
      const result = await response.json();
      expect(result.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
      expect(result.errors?.[0]?.message).not.toBe('Unexpected error.');
      expect(lookup).not.toHaveBeenCalled();
    } finally {
      lookup.mockRestore();
    }
  });
});

describe('GraphQL error masking', () => {
  const wrap = (original: Error) =>
    new GraphQLError(original.message, { path: ['field'], originalError: original });

  it('exposes typed domain errors with a code and HTTP status', async () => {
    const { ConflictError, NotFoundError, ValidationError } = await import(
      '../../exceptions/index.js'
    );
    const conflict = maskGraphQLError(
      wrap(new ConflictError('The last owner cannot be removed.')),
      'Unexpected error.',
      false,
    ) as GraphQLError;
    expect(conflict.message).toBe('The last owner cannot be removed.');
    expect(conflict.extensions).toMatchObject({ code: 'CONFLICT', http: { status: 409 } });
    expect(conflict.path).toEqual(['field']);

    const coded = maskGraphQLError(
      wrap(new ConflictError('Slug taken', 'SLUG_TAKEN')),
      'Unexpected error.',
      false,
    ) as GraphQLError;
    expect(coded.extensions.code).toBe('SLUG_TAKEN');

    const invalid = maskGraphQLError(
      wrap(new ValidationError('Precision not allowed by the ruleset.')),
      'Unexpected error.',
      false,
    ) as GraphQLError;
    expect(invalid.extensions).toMatchObject({ code: 'BAD_USER_INPUT', http: { status: 400 } });

    const missing = maskGraphQLError(
      wrap(new NotFoundError('Company not found in ARES.')),
      'Unexpected error.',
      false,
    ) as GraphQLError;
    expect(missing.extensions.code).toBe('NOT_FOUND');
  });

  it('keeps masking unexpected errors outside development', () => {
    const masked = maskGraphQLError(
      wrap(new Error('connect ECONNREFUSED 10.0.0.5:3306')),
      'Unexpected error.',
      false,
    ) as GraphQLError;
    expect(masked.message).toBe('Unexpected error.');
  });
});
