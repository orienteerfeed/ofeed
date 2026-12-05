import { API_DEFAULTS } from '../../constants/index.js';
import { jsonBody, okJson, zodToOpenApiSchema } from '../../config/openapi.helpers.js';
import type { OpenApiPathItem } from '../../config/openapi.types.js';
import { courseImportSchema, coursePutSchema } from './course-definition.schema.js';

const root = `${API_DEFAULTS.BASE_PATH}/events/{eventId}/courses`;
const event = {
  name: 'eventId',
  in: 'path',
  required: true,
  schema: { type: 'string' as const },
} as const;
const external = {
  name: 'externalId',
  in: 'path',
  required: true,
  schema: { type: 'string' as const },
} as const;
const common = { tags: ['Upload'], security: [{ BearerAuth: [] }, { BasicAuth: [] }] };
const errors = {
  401: okJson('Unauthorized'),
  403: okJson('Forbidden'),
  404: okJson('Not found'),
  409: okJson('Course or source conflict'),
  422: okJson('Invalid definitions'),
};

export const COURSE_DEFINITION_OPENAPI_PATHS: Record<string, OpenApiPathItem> = {
  [root]: {
    get: {
      ...common,
      operationId: 'listCourseDefinitions',
      summary: 'List active integration-managed courses',
      parameters: [event],
      responses: { 200: okJson('Courses and configuration revision'), ...errors },
    },
  },
  [`${root}/import`]: {
    post: {
      ...common,
      operationId: 'importCourseDefinitions',
      summary: 'Import maps, controls, course variants and classes atomically',
      parameters: [event],
      requestBody: jsonBody(zodToOpenApiSchema(courseImportSchema)),
      responses: { 200: okJson('Import outcome and configuration revision'), ...errors },
    },
  },
  [`${root}/{externalId}`]: {
    get: {
      ...common,
      operationId: 'getCourseDefinition',
      summary: 'Get course and rendering data',
      parameters: [event, external],
      responses: { 200: okJson('Course'), ...errors },
    },
    put: {
      ...common,
      operationId: 'putCourseDefinition',
      summary: 'Create or replace one course definition',
      parameters: [event, external],
      requestBody: jsonBody(zodToOpenApiSchema(coursePutSchema)),
      responses: { 200: okJson('Course updated'), 201: okJson('Course created'), ...errors },
    },
    delete: {
      ...common,
      operationId: 'archiveCourseDefinition',
      summary: 'Archive an unassigned course',
      parameters: [
        event,
        external,
        { name: 'source', in: 'query', required: true, schema: { type: 'string' } },
      ],
      responses: { 204: { description: 'Course archived or absent' }, ...errors },
    },
  },
};
