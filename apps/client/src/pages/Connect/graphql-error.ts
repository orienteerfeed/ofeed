import { CombinedGraphQLErrors } from '@apollo/client';

/** First `extensions.code` of a GraphQL error, or null for network errors. */
export function graphQLErrorCode(error: unknown): string | null {
  if (CombinedGraphQLErrors.is(error)) {
    const code = error.errors[0]?.extensions?.code;
    return typeof code === 'string' ? code : null;
  }
  return null;
}
