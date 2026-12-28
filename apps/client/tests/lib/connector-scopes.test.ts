import { CONNECTOR_SCOPES } from '@repo/shared';
import { describe, expect, it } from 'vitest';

import en from '@/i18n/locales/en/translation.json';
import { groupConnectorScopes, scopeKey } from '@/lib/connector-scopes';

describe('groupConnectorScopes', () => {
  it('groups in a fixed order and drops unknown scopes', () => {
    const grouped = groupConnectorScopes([
      'organizer:read',
      'bogus',
      'events:read',
      'entries:cancel',
    ]);
    expect(grouped.map(group => group.group)).toEqual([
      'public',
      'registration',
      'organizer',
    ]);
    expect(grouped[1]?.scopes[0]).toMatchObject({
      scope: 'entries:cancel',
      write: true,
      titleKey: 'Connector.Scopes.entries_cancel.Title',
    });
  });

  it('has a plain-language title and description for every scope', () => {
    const scopes = (
      en as {
        Connector: {
          Scopes: Record<string, { Title: string; Description: string }>;
        };
      }
    ).Connector.Scopes;
    for (const scope of CONNECTOR_SCOPES) {
      expect(scopes[scopeKey(scope)]?.Title, scope).toBeTruthy();
      expect(scopes[scopeKey(scope)]?.Description, scope).toBeTruthy();
    }
  });
});
