import { bodyLimit } from 'hono/body-limit';
import type { Context } from 'hono';
import { createRouter } from '../../lib/create-app.js';
import type { AppBindings } from '../../types/index.js';
import { ensureEventOwnerOrAdmin, isAuthzError } from '../../utils/authz.js';
import { error, success, validation } from '../../utils/responseApi.js';
import {
  courseDeleteSchema,
  courseIdSchema,
  courseImportSchema,
  coursePutSchema,
} from './course-definition.schema.js';
import { importCourseDefinitions, listCourseDefinitions } from './course-definition.service.js';
import { CourseDefinitionError } from './course-definition.source.js';

const router = createRouter();
const limit = bodyLimit({ maxSize: 2 * 1024 * 1024 });
const path = '/:eventId/courses';
const itemPath = '/:eventId/courses/:externalId';

async function run(c: Context<AppBindings>, eventId: string, operation: () => Promise<Response>) {
  try {
    await ensureEventOwnerOrAdmin(c.get('prisma'), c.get('authContext'), eventId);
    return await operation();
  } catch (cause) {
    if (isAuthzError(cause)) {
      const status = cause.statusCode === 404 ? 404 : cause.statusCode === 403 ? 403 : 401;
      return c.json(error(cause.message, status), status);
    }
    if (cause instanceof CourseDefinitionError)
      return c.json(error(cause.message, cause.status), cause.status);
    throw cause;
  }
}

router.get(path, (c) =>
  run(c, c.req.param('eventId'), async () => {
    const data = await listCourseDefinitions(c.req.param('eventId'));
    return c.json(success('Courses', { data }), 200);
  }),
);

router.get(itemPath, (c) =>
  run(c, c.req.param('eventId'), async () => {
    const id = courseIdSchema.safeParse(c.req.param('externalId'));
    if (!id.success) return c.json(validation(id.error.flatten()), 422);
    const data = await listCourseDefinitions(c.req.param('eventId'), id.data);
    return c.json(
      success('Course', { data: { course: data.courses[0], revision: data.revision } }),
      200,
    );
  }),
);

router.post(`${path}/import`, limit, (c) =>
  run(c, c.req.param('eventId'), async () => {
    const body: unknown = await c.req.json().catch(() => undefined);
    const parsed = courseImportSchema.safeParse(body);
    if (!parsed.success) return c.json(validation(parsed.error.flatten()), 422);
    const data = await importCourseDefinitions(c.req.param('eventId'), parsed.data);
    return c.json(success('Course configuration processed', { data }), 200);
  }),
);

router.put(itemPath, limit, (c) =>
  run(c, c.req.param('eventId'), async () => {
    const id = courseIdSchema.safeParse(c.req.param('externalId'));
    const parsed = coursePutSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!id.success || !parsed.success)
      return c.json(validation('Invalid course or external ID.'), 422);
    const input = courseImportSchema.parse({
      source: parsed.data.source,
      courses: [{ ...parsed.data.course, externalId: id.data }],
    });
    const data = await importCourseDefinitions(c.req.param('eventId'), input);
    const status = data.counts.created ? 201 : 200;
    return c.json(success('Course processed', { data }), status);
  }),
);

router.delete(itemPath, (c) =>
  run(c, c.req.param('eventId'), async () => {
    const id = courseIdSchema.safeParse(c.req.param('externalId'));
    const parsed = courseDeleteSchema.safeParse({ source: c.req.query('source') });
    if (!id.success || !parsed.success)
      return c.json(validation('Invalid source or external ID.'), 422);
    const input = courseImportSchema.parse(parsed.data);
    await importCourseDefinitions(c.req.param('eventId'), input, id.data);
    return c.body(null, 204);
  }),
);

export default router;
