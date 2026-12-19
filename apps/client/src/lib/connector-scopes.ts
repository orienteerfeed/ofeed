import {
  CONNECTOR_SCOPE_DEFINITIONS,
  type ConnectorScope,
  type ConnectorScopeGroup,
} from '@repo/shared';

export const CONNECTOR_SCOPE_GROUP_ORDER: readonly ConnectorScopeGroup[] = [
  'public',
  'personal',
  'registration',
  'organizer',
];

/** `organizer:entries:read` -> `organizer_entries_read` at the type level. */
type Underscored<S extends string> = S extends `${infer Head}:${infer Tail}`
  ? Underscored<`${Head}_${Tail}`>
  : S;
export type ConnectorScopeKey = Underscored<ConnectorScope>;

export interface PresentedScope {
  scope: ConnectorScope;
  group: ConnectorScopeGroup;
  write: boolean;
  financial: boolean;
  /** i18n key of the plain-language title, e.g. `Connector.Scopes.events_read.Title`. */
  titleKey: `Connector.Scopes.${ConnectorScopeKey}.Title`;
  descriptionKey: `Connector.Scopes.${ConnectorScopeKey}.Description`;
}

/** i18n keys cannot contain ':' (the namespace separator), so it becomes '_'. */
export const scopeKey = <S extends ConnectorScope>(scope: S) =>
  scope.replace(/:/g, '_') as Underscored<S>;

/**
 * Groups granted or requested scopes for display. Unknown scope strings are
 * dropped (the server never issues them; this only guards the UI).
 */
export function groupConnectorScopes(
  scopes: readonly string[]
): Array<{ group: ConnectorScopeGroup; scopes: PresentedScope[] }> {
  const known = scopes.filter(
    (scope): scope is ConnectorScope => scope in CONNECTOR_SCOPE_DEFINITIONS
  );
  return CONNECTOR_SCOPE_GROUP_ORDER.map(group => ({
    group,
    scopes: known
      .map(scope => CONNECTOR_SCOPE_DEFINITIONS[scope])
      .filter(definition => definition.group === group)
      .map((definition): PresentedScope => {
        const key: ConnectorScopeKey = scopeKey(definition.scope);
        return {
          scope: definition.scope,
          group: definition.group,
          write: definition.write,
          financial: definition.financial,
          titleKey: `Connector.Scopes.${key}.Title`,
          descriptionKey: `Connector.Scopes.${key}.Description`,
        };
      }),
  })).filter(entry => entry.scopes.length > 0);
}
