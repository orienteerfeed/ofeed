import { expect, test, type Page } from '@playwright/test';
import { buildMockEvent, eventDetailId } from './support/event-detail-fixtures';
import { mockApi } from './support/mock-api';

const names = ['Novák', 'Svoboda'];

function report(competitorId: number) {
  const leg = (
    index: number,
    from: string,
    to: string,
    estimatedLoss: number,
    position: number
  ) => ({
    index,
    from,
    to,
    duration: 120 + estimatedLoss,
    cumulative: 130 * index,
    legRank: position,
    legRankCount: 86,
    best: 110,
    sampleSize: 80,
    estimatedLoss,
    lossShare: Math.round((estimatedLoss / 132) * 100),
    position,
    positionCount: 86,
  });
  return {
    eventId: eventDetailId,
    eventName: 'Mistrovství ČR ve sprintu',
    classId: 1,
    className: 'H21E',
    competitor: {
      id: competitorId,
      firstname: 'Jan',
      lastname: names[competitorId - 1],
      organisation: 'SK Žabovřesky Brno',
      status: 'OK',
    },
    result: { timeSeconds: 2556, position: 12, rankedCount: 86 },
    unavailableReason: null,
    splitsPublishAt: null,
    summary: {
      totalEstimatedLoss: 132,
      timeWithoutLosses: 2424,
      lossReason: null,
      adjustedTimeReason: null,
    },
    legs: [
      leg(1, 'S', '31', 0, 20),
      leg(2, '31', '32', 84, 25),
      leg(3, '32', '33', 48, 18),
      leg(4, '33', 'F', 0, 12),
    ],
    topLossLegs: [2, 3],
    strongestLegs: [{ index: 4, percentFaster: 6 }],
    progressionReason: null,
    insights: [
      {
        code: 'POSITIONS_GAINED',
        percent: null,
        count: null,
        places: 6,
        control: '33',
      },
    ],
    methodology: { minReferenceSample: 3 },
    classCompetitors: names.map((lastname, index) => ({
      id: index + 1,
      firstname: 'Jan',
      lastname,
    })),
  };
}

const open = (page: Page, signedIn: boolean, theme: 'light' | 'dark') =>
  mockApi(page, {
    signedIn,
    theme,
    language: 'en',
    graphql: {
      Event: { event: buildMockEvent() },
      MyRaceCompetitor: { myRaceCompetitorId: signedIn ? 1 : null },
      RaceReport: variables => ({
        raceReport: report(Number(variables.competitorId)),
      }),
    },
  });

for (const [name, width, theme] of [
  ['desktop', 1280, 'light'],
  ['mobile', 390, 'dark'],
] as const) {
  test.describe(`performance report, ${name} ${theme}`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('signed-in user opens My performance and inspects it', async ({
      page,
    }) => {
      await open(page, true, theme);
      await page.goto(`/events/${eventDetailId}`);
      await page.getByRole('link', { name: 'My performance' }).click();
      await expect(page).toHaveURL(/performance-report\/1$/);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Jan Novák' })
      ).toBeVisible();
      await expect(page.getByText('Your result')).toBeVisible();
      await expect(page.getByText('40:24')).toBeVisible();

      const table = page.getByRole('table', { name: 'Leg analysis' });
      await table.getByRole('button', { name: '31 → 32' }).click();
      await expect(page.getByRole('status')).toContainText('+1:24');
      await page.screenshot({
        path: test.info().outputPath(`${name}.png`),
        fullPage: true,
      });
      // Only the table may scroll sideways, never the page.
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth
        )
      ).toBe(0);
    });

    test('anonymous visitor switches competitors and returns to results', async ({
      page,
    }) => {
      await open(page, false, theme);
      await page.goto(`/events/${eventDetailId}/performance-report/1`);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Jan Novák' })
      ).toBeVisible();
      await expect(page.getByText('Your result')).toHaveCount(0);
      await page.getByRole('combobox', { name: 'Competitor' }).click();
      await page.getByRole('option', { name: 'Svoboda Jan' }).click();
      await expect(page).toHaveURL(/performance-report\/2$/);
      await page.getByRole('link', { name: 'Back to results' }).click();
      await expect(page).toHaveURL(/tab=results/);
    });
  });
}

test('a leg without an estimate is not charted as a zero loss', async ({
  page,
}) => {
  const partial = report(1);
  const unknown = {
    ...partial,
    legs: partial.legs.map(leg =>
      leg.index === 1 ? { ...leg, estimatedLoss: null, lossShare: null } : leg
    ),
  };
  await mockApi(page, {
    language: 'en',
    graphql: { RaceReport: { raceReport: unknown } },
  });
  await page.goto(`/events/${eventDetailId}/performance-report/1`);
  const chart = page.getByRole('img', { name: /^Bar chart/ });
  const surface = chart.locator('.recharts-surface');
  const box = (await surface.boundingBox())!;
  const tooltip = chart.locator('.recharts-tooltip-wrapper');

  // Four equal bands after the 48 px axis: hover the first, then click the second.
  const band = (box.width - 56) / 4;
  await page.mouse.move(box.x + 48 + band / 2, box.y + box.height / 2);
  await expect(tooltip).toContainText('Start → 31');
  await expect(tooltip).toContainText('—');
  await expect(tooltip).not.toContainText('0:00');

  await chart.locator('.recharts-bar-rectangle path').first().click();
  // The tooltip is a status region too; only the readout lists the sample.
  await expect(
    page.getByRole('status').filter({ hasText: 'Compared finishers' })
  ).toContainText('31 → 32');
});
