import { GraphQLError } from 'graphql';
import { createYoga, maskError } from 'graphql-yoga';

import { ConflictError, NotFoundError, ValidationError } from '../exceptions/index.js';
import { isAuthzError } from '../utils/authz.js';
import { createGraphQLContextFromRequest, type GraphQLContext } from './context.js';
import { schema } from './schema.js';

function authzStatusToCode(statusCode: number): string {
  if (statusCode === 401) return 'UNAUTHENTICATED';
  if (statusCode === 403) return 'FORBIDDEN';
  if (statusCode === 404) return 'NOT_FOUND';
  return 'BAD_USER_INPUT';
}

/**
 * Typed domain errors carry messages written for users (REST returns them as
 * 409/400/404 too), so GraphQL exposes them with a code instead of masking.
 */
function domainErrorExtensions(error: unknown): { code: string; status: number } | null {
  if (error instanceof ConflictError) return { code: error.errorCode ?? 'CONFLICT', status: 409 };
  if (error instanceof ValidationError) return { code: 'BAD_USER_INPUT', status: 400 };
  if (error instanceof NotFoundError) return { code: 'NOT_FOUND', status: 404 };
  return null;
}

export function maskGraphQLError(error: unknown, message: string, isDev?: boolean): Error {
  const graphqlError = error as GraphQLError;
  const original = graphqlError.originalError;
  const located = (text: string, code: string, status: number) =>
    new GraphQLError(text, {
      nodes: graphqlError.nodes,
      source: graphqlError.source,
      positions: graphqlError.positions,
      path: graphqlError.path,
      extensions: { code, http: { status } },
    });
  if (isAuthzError(original)) {
    return located(original.message, authzStatusToCode(original.statusCode), original.statusCode);
  }
  const domain = domainErrorExtensions(original);
  if (domain && original instanceof Error) {
    return located(original.message, domain.code, domain.status);
  }
  return maskError(error, message, isDev);
}

export const yoga = createYoga<{
  requestId?: string;
  responseHeaders?: Headers;
}>({
  schema,
  graphqlEndpoint: '/graphql',
  context: async ({ request, requestId, responseHeaders }): Promise<GraphQLContext> => ({
    ...(await createGraphQLContextFromRequest(request, requestId)),
    responseHeaders,
  }),
  maskedErrors: { maskError: maskGraphQLError },
});
