import { expect, test } from '@playwright/test';
import { mockEvent, mockDiscovery } from './support/discovery-events';
import { buildMockEvent, eventDetailId } from './support/event-detail-fixtures';
import { mockApi } from './support/mock-api';

const HOUR = 60 * 60 * 1000;
const inHours = (hours: number) =>
  new Date(Date.now() + hours * HOUR).toISOString();

const closing = (entriesCloseAt: string) => ({
  entries: 'OPEN',
  entriesConfigured: true,
  entriesCloseAt,
});

test.describe('entries deadline on the landing page', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('marks entries closing within three hours in orange', async ({
    page,
  }) => {
    await mockDiscovery(page, {
      live: [],
      recent: [],
      upcoming: [
        mockEvent({
          id: 'closing-soon',
          name: 'Večerní sprint',
          entriesCloseAt: inHours(2),
        }),
        mockEvent({
          id: 'later',
          name: 'Víkendový závod',
          entriesCloseAt: inHours(48),
        }),
      ],
    });
    await page.goto('/');

    const region = page.getByRole('region', { name: 'Nejbližší akce' });
    const soon = region.getByText('Blíží se konec přihlášek');
    await expect(soon).toBeVisible();
    await expect(soon).toHaveClass(/text-closing/);
    await expect(region.getByText('Blíží se konec přihlášek')).toHaveCount(1);

    const open = region.getByText('Přihlášky otevřeny');
    await expect(open).toHaveCount(1);
    await expect(open).toHaveClass(/text-success/);
  });
});

test.describe('entries deadline on the event detail', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const [hours, label, colour] of [
    [2, 'Blíží se konec přihlášek', /text-closing/],
    [30, 'Přihlášky otevřeny', /text-success/],
  ] as const) {
    test(`shows "${label}" for a deadline in ${hours} h`, async ({ page }) => {
      const closeAt = inHours(hours);
      await mockApi(page, {
        graphql: {
          Event: {
            event: buildMockEvent({
              entriesCloseAt: closeAt,
              statusSummary: {
                __typename: 'EventStatusSummary',
                primary: 'UPCOMING',
                lifecycle: 'UPCOMING',
                results: 'NONE',
                ...closing(closeAt),
                officialResultsUrl: null,
                officialResultsSource: null,
                resultsOfficialAt: null,
                resultsOfficialCheckedAt: null,
              },
            }),
          },
        },
      });
      await page.goto(`/events/${eventDetailId}?tab=info`);
      const pill = page.getByText(label, { exact: true }).first();
      await expect(pill).toBeVisible();
      await expect(pill).toHaveClass(colour);
    });
  }
});
