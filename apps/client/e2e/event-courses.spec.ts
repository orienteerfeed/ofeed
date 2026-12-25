import { expect, test } from '@playwright/test';

import { managementGraphql } from './support/event-management-fixtures';
import { mockApi } from './support/mock-api';
import { EVENT_ID } from './support/organizer-fixtures';

type Values = Record<string, unknown>;
const inputOf = ({ input }: Values): Values => {
  const { eventId, ...values } = input as Values;
  expect(eventId).toBe(EVENT_ID);
  return values;
};

for (const viewport of [
  { name: 'desktop', width: 1280, height: 900, theme: 'dark' },
  { name: 'mobile', width: 390, height: 844, theme: 'light' },
] as const) {
  test(`edits courses and controls (${viewport.name})`, async ({ page }) => {
    let controls = [31, 32, 33, 45].map((code, index) => ({
      __typename: 'EventCourseControl',
      id: index + 1,
      code: String(code),
      alternativeCode: null as string | null,
      name: null as string | null,
      radio: code === 32,
      courseNames: ['A'],
    }));
    let courses = [
      {
        __typename: 'EventCourse',
        id: 10,
        name: 'A',
        length: 3200,
        climb: 90,
        controlCodes: ['31', '32', '33', '45'],
        classIds: [1],
      },
    ];
    const result = (id: number, updatedCompetitors = 0) => ({
      __typename: 'CourseEditResult',
      id,
      updatedCompetitors,
    });
    await page.setViewportSize(viewport);
    await mockApi(page, {
      signedIn: true,
      theme: viewport.theme,
      graphql: {
        ...managementGraphql,
        Event: {
          event: { ...managementGraphql.Event.event, dataSource: 'OFEED' },
        },
        EventCoursesSettings: () => ({
          eventCourses: { __typename: 'EventCourses', controls, courses },
          eventClasses: ['D21', 'H21', 'H35'].map((name, index) => ({
            __typename: 'Class',
            id: index + 1,
            name,
          })),
        }),
        ControlUpdate: (variables: Values) => {
          const { controlId, ...values } = inputOf(variables);
          controls = controls.map(row =>
            row.id === controlId ? { ...row, ...values } : row
          );
          return { controlUpdate: result(Number(controlId), 2) };
        },
        CourseCreate: (variables: Values) => {
          const values = inputOf(variables);
          courses = [
            ...courses,
            { ...courses[0]!, ...values, id: 11 } as (typeof courses)[number],
          ];
          return { courseCreate: result(11) };
        },
      },
    });
    await page.goto(`/events/${EVENT_ID}/manage/settings?tab=courses`);
    await expect(
      page.getByText('Kategorie bez tratě: H21, H35.')
    ).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath('tab.png'),
      fullPage: true,
    });

    const dialog = page.getByRole('dialog');
    await page.getByRole('button', { name: 'Upravit kontrolu 33' }).click();
    await dialog.getByLabel('Alternativní kód').fill('45');
    await dialog.getByRole('button', { name: 'Uložit' }).click();
    await expect(
      dialog.getByText('Tento kód už patří jiné kontrole.')
    ).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('control.png') });
    await dialog.getByLabel('Alternativní kód').fill('133');
    await dialog.getByRole('button', { name: 'Uložit' }).click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByText('Přepočítané výsledky závodníků: 2')
    ).toBeVisible();
    const table = page.getByRole('table', { name: 'Kontroly' });
    await expect(table.getByText('133', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Přidat trať' }).click();
    await dialog.getByLabel('Název').fill('B');
    await dialog.getByLabel('Kontroly').fill('31-133-45');
    await dialog.getByRole('button', { name: 'Vytvořit' }).click();
    await expect(
      dialog.getByText('Tyto kódy jsou alternativní: 133.')
    ).toBeVisible();
    await dialog.getByLabel('Kontroly').fill('31-33-51');
    await expect(
      dialog.getByText('Při uložení se založí nové kontroly: 51')
    ).toBeVisible();
    await dialog.getByLabel('H21').click();
    await page.screenshot({ path: test.info().outputPath('course.png') });
    const overflow = await dialog.evaluate(
      element => element.scrollWidth - element.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await dialog.getByRole('button', { name: 'Vytvořit' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('31 – 33 – 51')).toBeVisible();
    await expect(page.getByText('Kategorie bez tratě: H35.')).toBeVisible();
  });
}
