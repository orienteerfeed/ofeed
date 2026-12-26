import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AppBindings } from '../../../types/index.js';
import db from '../../../db/prisma.js';
import { CLASSES_UPDATED, pubsub } from '../../../lib/pubsub.js';
import routes from '../course-definition.routes.js';
import upload from '../../upload/upload.routes.js';
import {
  checkCourseSource,
  IOF_COURSE_SOURCE,
  lockCourseEvent,
} from '../course-definition.source.js';
import { courseImportSchema } from '../course-definition.schema.js';
import * as courseSource from '../course-definition.source.js';

it('requires a revision and an explicit flag for an empty sync', () => {
  expect(courseImportSchema.safeParse({ source: 'quickevent', mode: 'sync' }).success).toBe(false);
  expect(
    courseImportSchema.safeParse({
      source: 'quickevent',
      mode: 'sync',
      revision: 0,
      allowEmpty: true,
    }).success,
  ).toBe(true);
});

it('accepts omitted, null and positive team sizes, but rejects zero', () => {
  const parse = (settings: object) =>
    courseImportSchema.safeParse({
      source: 'quickevent',
      classes: [{ externalId: 'a', name: 'A', settings }],
    }).success;

  expect(parse({})).toBe(true);
  expect(parse({ minTeamMembers: null, maxTeamMembers: null })).toBe(true);
  expect(parse({ minTeamMembers: 1, maxTeamMembers: 4 })).toBe(true);
  expect(parse({ minTeamMembers: 0 })).toBe(false);
  expect(parse({ maxTeamMembers: 0 })).toBe(false);
});

describe.runIf(process.env.RUN_COURSE_IMPORT_DB_TESTS === '1')(
  'course import REST integration',
  () => {
    const app = new Hono<AppBindings>();
    const base = '/rest/v1/events';
    const eventId = randomUUID();
    let userId: number;
    let classId: number;
    let sportId: number;
    let currencyId: number;
    let createdCurrency = false;
    const name = `test-${eventId}`;

    app.use('*', async (c, next) => {
      c.set('prisma', db);
      c.set('authContext', {
        isAuthenticated: true,
        type: 'jwt',
        userId: c.req.header('x-test-other') ? -1 : userId,
      });
      await next();
    });
    app.route(base, routes);
    app.route('/rest/v1/upload', upload);
    const eventPath = `${base}/${eventId}/courses`;
    const post = (body: object, otherUser = false) =>
      app.request(`${eventPath}/import`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(otherUser ? { 'x-test-other': '1' } : {}),
        },
        body: JSON.stringify(body),
      });

    const fixture = {
      source: 'quickevent',
      maps: [
        { externalId: 'west', unit: 'MM', rendering: { xDirection: 'right', yDirection: 'up' } },
        { externalId: 'east', unit: 'PX', rendering: { xDirection: 'right', yDirection: 'down' } },
      ],
      controls: [
        { code: 'S', type: 'START' },
        {
          code: '31',
          type: 'CONTROL',
          radio: true,
          gps: { lat: 50, lon: 14 },
          positions: [
            { mapExternalId: 'west', x: 10, y: 20 },
            { mapExternalId: 'east', x: 30, y: 40 },
          ],
        },
        { code: 'F', type: 'FINISH' },
      ],
      courses: [
        {
          externalId: 'a',
          name: 'A',
          family: 'fork',
          mapExternalId: 'west',
          controls: [{ code: 'S' }, { code: '31', mapText: '1' }, { code: 'F' }],
        },
        {
          externalId: 'b',
          name: 'B',
          family: 'fork',
          mapExternalId: 'east',
          controls: [{ code: 'S' }, { code: '31', mapText: '1' }, { code: 'F' }],
        },
      ],
      classes: [
        {
          externalId: 'new-id',
          iofExternalId: 'existing-iof',
          name: 'H21',
          courseExternalIds: ['a', 'b'],
          settings: { fee: '250.00', maxNumberOfCompetitors: 30, resultListMode: 'Unordered' },
        },
      ],
    };

    beforeAll(async () => {
      const user = await db.user.create({
        data: {
          email: `${eventId}@example.invalid`,
          firstname: 'Course',
          lastname: 'Test',
          password: 'not-a-login',
        },
      });
      userId = user.id;
      sportId = (await db.sport.create({ data: { name } })).id;
      const currency = await db.currency.findUnique({ where: { iso4217Alpha3: 'CZK' } });
      createdCurrency = !currency;
      currencyId =
        currency?.id ??
        (
          await db.currency.create({
            data: { name: 'Czech koruna', iso4217Alpha3: 'CZK' },
          })
        ).id;
      await db.event.create({
        data: { id: eventId, sportId, currencyId, createdById: userId, members: { create: { userId: userId, roles: { create: { role: 'OWNER' } } } }, date: new Date(), name },
      });
      classId = (
        await db.class.create({ data: { eventId, externalId: 'existing-iof', name: 'H21' } })
      ).id;
    });

    afterAll(async () => {
      if (classId) await db.class.deleteMany({ where: { eventId } });
      if (userId) {
        await db.event.deleteMany({ where: { id: eventId } });
        await db.user.delete({ where: { id: userId } });
      }
      if (sportId) await db.sport.delete({ where: { id: sportId } });
      if (createdCurrency && currencyId) await db.currency.delete({ where: { id: currencyId } });
      await db.$disconnect();
    });

    it('boots a blank event without any previous file or category import', async () => {
      const blankId = randomUUID();
      await db.event.create({
        data: {
          id: blankId,
          sportId,
          currencyId,
          createdById: userId, members: { create: { userId: userId, roles: { create: { role: 'OWNER' } } } },
          date: new Date(),
          name,
        },
      });
      try {
        const response = await app.request(`${base}/${blankId}/courses/import`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(fixture),
        });
        expect(response.status, await response.clone().text()).toBe(200);
        const row = await db.class.findFirstOrThrow({ where: { eventId: blankId } });
        expect(row.externalId).toBe('existing-iof');
        expect(await db.classCourseVariant.count({ where: { classId: row.id } })).toBe(2);
        expect(await db.competitor.count({ where: { classId: row.id } })).toBe(0);
      } finally {
        await db.class.deleteMany({ where: { eventId: blankId } });
        await db.event.delete({ where: { id: blankId } });
      }
    });

    it.each([
      ['course-first', 'StartList', false],
      ['xml-first', 'StartList', false],
      ['course-first', 'ResultList', true],
      ['xml-first', 'ResultList', true],
    ] as const)(
      'serializes concurrent %s / %s imports (existing category: %s)',
      async (order, root, existing) => {
        const parallelId = randomUUID();
        await db.event.create({
          data: {
            id: parallelId,
            sportId,
            currencyId,
            createdById: userId,
            members: { create: { userId, roles: { create: { role: 'OWNER' } } } },
            date: new Date(),
            name,
          },
        });
        const initial = existing
          ? await db.class.create({
              data: { eventId: parallelId, externalId: 'RACE-CLASS', name: 'H21' },
            })
          : null;
        const importCourse = async () =>
          app.request(`${base}/${parallelId}/courses/import`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              ...fixture,
              classes: [{ ...fixture.classes[0], iofExternalId: 'RACE-CLASS' }],
            }),
          });
        const importXml = async () => {
          const group = root === 'StartList' ? 'ClassStart' : 'ClassResult';
          const form = new FormData();
          form.set('eventId', parallelId);
          form.set('validateXml', 'false');
          form.set(
            'file',
            new Blob(
              [
                `
            <${root} xmlns="http://www.orienteering.org/datastandard/3.0" iofVersion="3.0">
              <Event><Name>Parallel import</Name></Event>
              <${group}><Class maxNumberOfCompetitors="3" resultListMode="Default">
                <Id>race-class</Id><Name>H21</Name>
              </Class></${group}>
            </${root}>`,
              ],
              { type: 'application/xml' },
            ),
            'parallel.xml',
          );
          return app.request('/rest/v1/upload/iof', { method: 'POST', body: form });
        };

        // Hold the real database event lock in the first request until the
        // second request reaches the same lock. No simulated insert failures.
        function deferred() {
          let resolve!: () => void;
          const promise = new Promise<void>((done) => {
            resolve = done;
          });
          return { promise, resolve };
        }
        const firstLocked = deferred();
        const secondAttempted = deferred();
        const release = deferred();
        const actualLock = courseSource.lockCourseEvent;
        let attempts = 0;
        using lock = vi
          .spyOn(courseSource, 'lockCourseEvent')
          .mockImplementation(async (tx, id) => {
            if (id !== parallelId) return actualLock(tx, id);
            const attempt = ++attempts;
            if (attempt === 2) secondAttempted.resolve();
            const event = await actualLock(tx, id);
            if (attempt === 1) {
              firstLocked.resolve();
              await release.promise;
            }
            return event;
          });
        const first = order === 'course-first' ? importCourse() : importXml();
        let second: Promise<Response> | undefined;
        try {
          await Promise.race([
            firstLocked.promise,
            first.then(async (response) => {
              throw new Error(
                `First request did not lock: ${response.status} ${await response.clone().text()}`,
              );
            }),
          ]);
          second = order === 'course-first' ? importXml() : importCourse();
          await Promise.race([
            secondAttempted.promise,
            second.then(async (response) => {
              throw new Error(
                `Second request did not lock: ${response.status} ${await response.clone().text()}`,
              );
            }),
          ]);
          release.resolve();
          const responses = await Promise.all([first, second]);
          for (const response of responses) {
            expect(response.status, await response.clone().text()).toBe(200);
          }
          expect(lock).toHaveBeenCalledTimes(2);
          const categories = await db.class.findMany({ where: { eventId: parallelId } });
          expect(categories).toHaveLength(1);
          expect(categories[0]).toMatchObject({
            ...(initial ? { id: initial.id } : {}),
            courseImportExternalId: fixture.classes[0].externalId,
            maxNumberOfCompetitors: 30,
            resultListMode: 'Unordered',
          });
          expect(categories[0]!.externalId?.toLowerCase()).toBe('race-class');
          expect(await db.classCourseVariant.count({ where: { classId: categories[0]!.id } })).toBe(
            2,
          );
        } finally {
          release.resolve();
          await Promise.allSettled(second ? [first, second] : [first]);
          await db.class.deleteMany({ where: { eventId: parallelId } });
          await db.event.delete({ where: { id: parallelId } });
        }
      },
      20000,
    );

    it('does not replace an external ID when a sync supplies the same course name', async () => {
      const reimportId = randomUUID();
      await db.event.create({
        data: { id: reimportId, sportId, currencyId, createdById: userId, members: { create: { userId: userId, roles: { create: { role: 'OWNER' } } } }, date: new Date(), name },
      });
      const sync = (courseId: string, revision: number) =>
        app.request(`${base}/${reimportId}/courses/import`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            source: 'quickevent',
            mode: 'sync',
            revision,
            controls: [
              { code: 'S1', type: 'START' },
              { code: '31', type: 'CONTROL' },
              { code: 'F1', type: 'FINISH' },
            ],
            courses: [
              {
                externalId: courseId,
                name: 'D21C',
                controls: [{ code: 'S1' }, { code: '31' }, { code: 'F1' }],
              },
            ],
            classes: [{ externalId: '7', name: 'D21C', courseExternalIds: [courseId] }],
          }),
        });
      try {
        const first = await sync('1', 0);
        expect(first.status, await first.clone().text()).toBe(200);
        const course = await db.course.findFirstOrThrow({ where: { eventId: reimportId } });
        const second = await sync('10', 1);
        expect(second.status, await second.clone().text()).toBe(409);
        const rows = await db.course.findMany({ where: { eventId: reimportId } });
        expect(rows).toMatchObject([{ id: course.id, externalId: '1', archivedAt: null }]);
        expect(await db.event.findUnique({ where: { id: reimportId } })).toMatchObject({
          courseDefinitionRevision: 1,
        });
        const category = await db.class.findFirstOrThrow({ where: { eventId: reimportId } });
        expect(category.courseId).toBe(course.id);
        const state = await db.eventImportState.findFirstOrThrow({
          where: { eventId: reimportId, sourceType: 'API', payloadType: 'CourseData' },
        });
        expect(state).toMatchObject({ successCount: 1, skippedCount: 0 });
        expect(state.lastSuccessfulImportAt).not.toBeNull();
      } finally {
        await db.class.deleteMany({ where: { eventId: reimportId } });
        await db.event.delete({ where: { id: reimportId } });
      }
    });

    it('changes the course and the course of a category that already have results', async () => {
      const resultsId = randomUUID();
      await db.event.create({
        data: { id: resultsId, sportId, currencyId, createdById: userId, members: { create: { userId: userId, roles: { create: { role: 'OWNER' } } } }, date: new Date(), name },
      });
      const sync = (codes: string[], revision: number) =>
        app.request(`${base}/${resultsId}/courses/import`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            source: 'quickevent',
            mode: 'sync',
            revision,
            controls: [
              { code: 'S1', type: 'START' },
              { code: '31', type: 'CONTROL' },
              { code: '32', type: 'CONTROL' },
              { code: 'F1', type: 'FINISH' },
            ],
            courses: [
              {
                externalId: '1',
                name: 'H21',
                length: 5000,
                controls: [{ code: 'S1' }, ...codes.map((code) => ({ code })), { code: 'F1' }],
              },
            ],
            classes: [{ externalId: '7', name: 'H21', courseExternalIds: ['1'] }],
          }),
        });
      try {
        const category = await db.class.create({ data: { eventId: resultsId, name: 'H21' } });
        await db.competitor.create({
          data: {
            classId: category.id,
            firstname: 'Course',
            lastname: 'Tester',
            registration: 'TEST',
            time: 1800,
            status: 'OK',
            splits: { create: [{ controlCode: 31, time: 600 }] },
          },
        });
        const first = await sync(['31'], 0);
        expect(first.status, await first.clone().text()).toBe(200);
        const second = await sync(['32', '31'], 1);
        expect(second.status, await second.clone().text()).toBe(200);
        const course = await db.course.findFirstOrThrow({
          where: { eventId: resultsId },
          include: { courseControls: { orderBy: { sequence: 'asc' } } },
        });
        expect((await db.class.findUniqueOrThrow({ where: { id: category.id } })).courseId).toBe(
          course.id,
        );
        expect(course.controlsCount).toBe(2);
        expect(await db.split.count({ where: { competitor: { classId: category.id } } })).toBe(1);
      } finally {
        await db.split.deleteMany({ where: { competitor: { class: { eventId: resultsId } } } });
        await db.competitor.deleteMany({ where: { class: { eventId: resultsId } } });
        await db.class.deleteMany({ where: { eventId: resultsId } });
        await db.event.delete({ where: { id: resultsId } });
      }
    });

    it('stores IOF v3 GPS and map positions through the existing upload route', async () => {
      const iofId = randomUUID();
      await db.event.create({
        data: {
          id: iofId,
          sportId,
          currencyId,
          createdById: userId, members: { create: { userId: userId, roles: { create: { role: 'OWNER' } } } },
          date: new Date(),
          name,
        },
      });
      try {
        const category = await db.class.create({ data: { eventId: iofId, name: 'A' } });
        await db.competitor.create({
          data: {
            classId: category.id,
            firstname: 'Course',
            lastname: 'Tester',
            registration: 'TEST',
            startTime: new Date(),
          },
        });
        const xml = readFileSync(
          new URL('./fixtures/course-data.xml', import.meta.url),
          'utf8',
        ).replace('<Map>', '<Map><Id>1</Id>');
        const sendXml = () => {
          const form = new FormData();
          form.set('eventId', iofId);
          form.set('validateXml', 'false');
          form.set('file', new Blob([xml], { type: 'application/xml' }), 'coursedata.xml');
          return app.request('/rest/v1/upload/iof', { method: 'POST', body: form });
        };
        const first = await sendXml();
        expect(first.status, await first.clone().text()).toBe(200);
        const saved = await db.control.findUniqueOrThrow({
          where: {
            eventId_code: { eventId: iofId, code: 'S1' },
          },
        });
        expect(saved).toMatchObject({
          latitude: 49.976484,
          longitude: 16.21053,
          altitude: 300.9,
          mapX: -79.2,
          mapY: -86.3,
          mapUnit: 'MM',
          positions: [{ mapExternalId: '1', x: -79.2, y: -86.3 }],
        });
        const repeated = await sendXml();
        expect(repeated.status, await repeated.clone().text()).toBe(200);
        expect((await repeated.json()).results.skipped).toBe(true);
        expect(
          await db.control.findUniqueOrThrow({
            where: {
              eventId_code: { eventId: iofId, code: 'S1' },
            },
          }),
        ).toMatchObject({ id: saved.id });
      } finally {
        await db.competitor.deleteMany({ where: { class: { eventId: iofId } } });
        await db.class.deleteMany({ where: { eventId: iofId } });
        await db.event.delete({ where: { id: iofId } });
      }
    });

    it('rolls back IOF category and course writes and leaves REST available after a failed import', async () => {
      const rollbackId = randomUUID();
      await db.event.create({
        data: { id: rollbackId, sportId, currencyId, createdById: userId, members: { create: { userId: userId, roles: { create: { role: 'OWNER' } } } }, date: new Date(), name },
      });
      try {
        const category = await db.class.create({
          data: { eventId: rollbackId, name: 'A', length: 10 },
        });
        await db.competitor.create({
          data: {
            classId: category.id,
            firstname: 'Course',
            lastname: 'Tester',
            registration: 'TEST',
            startTime: new Date(),
          },
        });
        // The second course's family exceeds the DB limit. The class writes and
        // earlier course writes must roll back, not just the ownership claim.
        const xml = readFileSync(
          new URL('./fixtures/course-data.xml', import.meta.url),
          'utf8',
        ).replace(
          '<Name>B</Name>',
          '<Name>B</Name><CourseFamily>' + 'X'.repeat(129) + '</CourseFamily>',
        );
        const form = new FormData();
        form.set('eventId', rollbackId);
        form.set('validateXml', 'false');
        form.set('file', new Blob([xml], { type: 'application/xml' }), 'coursedata.xml');
        const failed = await app.request('/rest/v1/upload/iof', { method: 'POST', body: form });
        expect(failed.status, await failed.clone().text()).toBe(500);
        expect(await db.event.findUnique({ where: { id: rollbackId } })).toMatchObject({
          courseDefinitionSource: null,
          courseDefinitionRevision: 0,
        });
        expect(await db.class.findMany({ where: { eventId: rollbackId } })).toMatchObject([
          { id: category.id, name: 'A', length: 10 },
        ]);
        expect(await db.course.count({ where: { eventId: rollbackId } })).toBe(0);
        const rest = await app.request(`${base}/${rollbackId}/courses/import`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(fixture),
        });
        expect(rest.status, await rest.clone().text()).toBe(200);
        expect(await db.event.findUnique({ where: { id: rollbackId } })).toMatchObject({
          courseDefinitionSource: 'api:quickevent',
          courseDefinitionRevision: 1,
        });
      } finally {
        await db.competitor.deleteMany({ where: { class: { eventId: rollbackId } } });
        await db.class.deleteMany({ where: { eventId: rollbackId } });
        await db.event.delete({ where: { id: rollbackId } });
      }
    });

    it('previews, imports idempotently, reuses the IOF category and renders per-map positions', async () => {
      using published = vi.spyOn(pubsub, 'publish');
      const classUpdates = () =>
        published.mock.calls.filter(([topic]) => topic === CLASSES_UPDATED(eventId));

      const preview = await post({ ...fixture, dryRun: true });
      expect(preview.status, await preview.clone().text()).toBe(200);
      expect(await db.course.count({ where: { eventId } })).toBe(0);
      expect(classUpdates()).toHaveLength(0);
      expect((await post(fixture, true)).status).toBe(403);
      const [first, second] = await Promise.all([post(fixture), post(fixture)]);
      expect(first.status, await first.clone().text()).toBe(200);
      expect(second.status, await second.clone().text()).toBe(200);
      const counts = (await Promise.all([first.json(), second.json()]))
        .map((r) => r.results.data.counts.created)
        .sort();
      expect(counts).toEqual([0, 7]);
      expect(classUpdates()).toEqual([[CLASSES_UPDATED(eventId), { classesUpdated: eventId }]]);
      expect(await db.class.count({ where: { eventId } })).toBe(1);
      expect(await db.classCourseVariant.count({ where: { classId } })).toBe(2);
      expect((await db.class.findUniqueOrThrow({ where: { id: classId } })).fee?.toString()).toBe(
        '250',
      );
      const detail = await app.request(`${eventPath}/a`);
      const data = (await detail.json()).results.data;
      expect(data.course.courseControls[1].control.positions).toEqual([
        { mapExternalId: 'east', x: 30, y: 40 },
        { mapExternalId: 'west', x: 10, y: 20 },
      ]);
      expect(data.course.map.rendering.yDirection).toBe('up');
      expect(data.revision).toBe(1);
      expect((await post({ ...fixture, source: 'meos' })).status).toBe(409);
      await expect(
        db.$transaction(async (tx) => {
          const row = await lockCourseEvent(tx, eventId);
          checkCourseSource(row.courseDefinitionSource, IOF_COURSE_SOURCE);
        }),
      ).rejects.toMatchObject({ status: 409 });

      const bad = await post({
        source: 'quickevent',
        controls: [{ code: '99', type: 'CONTROL' }],
        classes: [{ externalId: 'wrong', name: 'H21', courseExternalIds: ['a'] }],
      });
      expect(bad.status).toBe(409);
      expect(await db.control.findFirst({ where: { eventId, code: '99' } })).toBeNull();

      expect(
        (
          await post({
            source: 'quickevent',
            mode: 'sync',
            revision: 1,
            courses: [fixture.courses[0]],
            classes: [{ ...fixture.classes[0], settings: { awardedPlaces: 5 } }],
          })
        ).status,
      ).toBe(409);
      expect(classUpdates()).toHaveLength(1);
      expect((await db.class.findUniqueOrThrow({ where: { id: classId } })).awardedPlaces).not.toBe(
        5,
      );
      const beforeArchive = await db.course.findFirstOrThrow({
        where: { eventId, externalId: 'b' },
        include: { courseControls: { orderBy: { sequence: 'asc' } } },
      });
      const sync = await post({
        source: 'quickevent',
        mode: 'sync',
        revision: 1,
        courses: [fixture.courses[0]],
        classes: [{ ...fixture.classes[0], courseExternalIds: ['a'] }],
      });
      expect(sync.status, await sync.clone().text()).toBe(200);
      expect((await sync.json()).results.data.counts.deleted).toBe(1);
      expect(await db.course.findUnique({ where: { id: beforeArchive.id } })).toMatchObject({
        externalId: 'b',
        archivedAt: expect.any(Date),
      });
      expect(classUpdates()).toHaveLength(2);
      expect((await app.request(`${eventPath}/b`)).status).toBe(404);
      expect(
        (
          await post({
            source: 'quickevent',
            mode: 'sync',
            revision: 1,
            courses: [fixture.courses[1]],
          })
        ).status,
      ).toBe(409);
      const restore = await post({ source: 'quickevent', courses: [fixture.courses[1]] });
      expect(restore.status, await restore.clone().text()).toBe(200);
      const restored = await db.course.findUniqueOrThrow({
        where: { id: beforeArchive.id },
        include: { courseControls: { orderBy: { sequence: 'asc' } } },
      });
      expect(restored).toMatchObject({ externalId: 'b', archivedAt: null });
      expect(restored.courseControls).toEqual(beforeArchive.courseControls);
    });
  },
);
