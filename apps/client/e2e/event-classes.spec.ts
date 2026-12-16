import { expect, test } from '@playwright/test';

import { managementGraphql } from './support/event-management-fixtures';
import { mockApi } from './support/mock-api';
import { EVENT_ID } from './support/organizer-fixtures';

const base = {
  __typename: 'Class',
  id: 1,
  name: 'D21',
  maxNumberOfCompetitors: 50,
  competitorsCount: 10,
  minAge: 19,
  maxAge: null as number | null,
  minTeamMembers: null,
  maxTeamMembers: null,
  sex: 'F',
  resultListMode: null as string | null,
  fee: 150,
  lateEntryFeeDisabled: false,
  awardedPlaces: 3,
  startMode: null as string | null,
  startName: null as string | null,
  startWindowFrom: null,
  startWindowTo: null,
};

for (const viewport of [
  { name: 'desktop', width: 1280, height: 900, theme: 'dark' },
  { name: 'mobile', width: 390, height: 844, theme: 'light' },
] as const) {
  test(`creates, renames and deletes a class (${viewport.name})`, async ({
    page,
  }) => {
    let classes = [base];
    await page.setViewportSize(viewport);
    await mockApi(page, {
      signedIn: true,
      theme: viewport.theme,
      graphql: {
        ...managementGraphql,
        Event: {
          event: { ...managementGraphql.Event.event, dataSource: 'OFEED' },
        },
        EventClassesSettings: () => ({ eventClasses: classes }),
        ClassCreate: ({ input }: Record<string, unknown>) => {
          const { eventId, ...values } = input as Record<string, unknown>;
          expect(eventId).toBe(EVENT_ID);
          classes = [
            ...classes,
            { ...base, ...values, id: 2, competitorsCount: 0 },
          ];
          return { classCreate: { __typename: 'Class', id: 2 } };
        },
        ClassUpdate: ({ input }: Record<string, unknown>) => {
          const { classId, ...values } = input as Record<string, unknown>;
          classes = classes.map(row =>
            row.id === classId ? { ...row, ...values } : row
          );
          return {
            classUpdate: { __typename: 'ResponseMessage', message: 'ok' },
          };
        },
        ClassDelete: ({ classId }: Record<string, unknown>) => {
          classes = classes.filter(row => row.id !== classId);
          return {
            classDelete: { __typename: 'ResponseMessage', message: 'ok' },
          };
        },
      },
    });
    await page.goto(`/events/${EVENT_ID}/manage/settings?tab=classes`);
    const table = page.getByRole('table');
    await page.getByRole('button', { name: 'Přidat kategorii' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Název').fill('d21');
    await dialog.getByRole('button', { name: 'Vytvořit' }).click();
    await expect(
      dialog.getByText('Akce už kategorii s tímto názvem má.')
    ).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('dialog.png') });
    const overflow = await dialog.evaluate(
      element => element.scrollWidth - element.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await dialog.getByLabel('Název').fill('D16');
    await dialog.getByLabel('Pohlaví').click();
    await page.getByRole('option', { name: /žen/i }).click();
    await dialog.getByRole('button', { name: 'Vytvořit' }).click();
    await expect(dialog).toBeHidden();
    await expect(table.getByText('D16', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Akce pro kategorii D16' }).click();
    await page.getByRole('menuitem', { name: 'Upravit' }).click();
    await dialog.getByLabel('Název').fill('D16A');
    await dialog.getByRole('button', { name: 'Uložit' }).click();
    await expect(table.getByText('D16A', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Akce pro kategorii D16A' }).click();
    await page.getByRole('menuitem', { name: 'Upravit' }).click();
    await page.screenshot({ path: test.info().outputPath('edit.png') });
    await dialog.getByRole('button', { name: 'Smazat' }).click();
    await page
      .getByRole('button', { name: 'Smazat včetně závislých dat' })
      .click();
    await expect(table.getByText('D16A', { exact: true })).toBeHidden();
    await expect(table.getByText('D21', { exact: true })).toBeVisible();
  });
}
