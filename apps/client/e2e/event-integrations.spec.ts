import { expect, test } from '@playwright/test';

import {
  EVENT_PERMISSIONS,
  managementGraphql,
} from './support/event-management-fixtures';
import { mockApi } from './support/mock-api';
import { EVENT_ID } from './support/organizer-fixtures';

const disconnected = {
  __typename: 'EventIntegration',
  eventId: EVENT_ID,
  provider: 'ORESULTS',
  available: true,
  enabled: false,
  hasApiKey: false,
  apiKeyHint: null as string | null,
  startListUploadedAt: null as string | null,
  resultsUploadedAt: null as string | null,
  lastErrorCode: null as string | null,
  lastErrorDetail: null as string | null,
};

for (const viewport of [
  { name: 'desktop', width: 1280, height: 900, theme: 'dark' },
  { name: 'mobile', width: 390, height: 844, theme: 'light' },
] as const) {
  test(`connects OResults and shows a refused upload (${viewport.name})`, async ({
    page,
  }) => {
    let current = disconnected;
    let saved: Record<string, unknown> | undefined;
    await page.setViewportSize(viewport);
    await mockApi(page, {
      signedIn: true,
      theme: viewport.theme,
      graphql: {
        ...managementGraphql,
        Event: {
          event: { ...managementGraphql.Event.event, dataSource: 'OFEED' },
        },
        MyEventAccess: {
          myEventAccess: {
            eventId: EVENT_ID,
            organizationId: 'org-1',
            roles: ['OWNER'],
            permissions: [...EVENT_PERMISSIONS, 'event.integrations.manage'],
          },
        },
        EventIntegrations: () => ({ eventIntegrations: [current] }),
        SaveEventIntegration: (variables: Record<string, unknown>) => {
          saved = variables;
          current = {
            ...disconnected,
            enabled: true,
            hasApiKey: true,
            apiKeyHint: '6789',
            startListUploadedAt: '2026-05-17T07:00:00Z',
            lastErrorCode: 'REJECTED',
            lastErrorDetail: 'HTTP 400: Invalid API token',
          };
          return { saveEventIntegration: current };
        },
      },
    });
    await page.goto(`/events/${EVENT_ID}/manage/settings?tab=integrations`);
    const key = page.getByLabel('API klíč akce');
    await key.fill('test-api-key-0123456789');
    await page.screenshot({
      path: test.info().outputPath('new.png'),
      fullPage: true,
    });
    await page.getByRole('button', { name: 'Uložit', exact: true }).click();
    await expect(page.getByText('OResults data odmítl.')).toBeVisible();
    expect(saved).toMatchObject({
      provider: 'ORESULTS',
      enabled: true,
      apiKey: 'test-api-key-0123456789',
    });
    await expect(key).toHaveValue('');
    await page.screenshot({
      path: test.info().outputPath('refused.png'),
      fullPage: true,
    });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
}
