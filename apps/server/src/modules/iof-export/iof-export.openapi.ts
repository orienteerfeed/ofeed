import type { OpenApiPathItem } from '../../config/openapi.types.js';
import { okJson } from '../../config/openapi.helpers.js';
import { API_DEFAULTS } from '../../constants/index.js';

export const IOF_EXPORT_OPENAPI_PATHS: Record<string, OpenApiPathItem> = {
  [`${API_DEFAULTS.BASE_PATH}/events/{eventId}/exports/iof/{document}`]: {
    get: {
      tags: ['Events'],
      operationId: 'downloadIofXmlExport',
      summary: 'Download an IOF XML 3.0 export',
      description:
        'Streams a document valid against IOF.xsd (datastandard-v3) with creator "OFeed <version>". ' +
        'OFeed data without an IOF element are in Extensions, namespace https://ofeed.live/xml/extensions/1. ' +
        'Permissions: start-list needs startlist.read, result-list results.read, course-data courses.read, entry-list entries.read. ' +
        'Contains personal data (names, registration numbers, cards, clubs); returned as a private no-store attachment.',
      security: [{ BearerAuth: [] }],
      parameters: [
        { name: 'eventId', in: 'path', required: true, schema: { type: 'string' } },
        {
          name: 'document',
          in: 'path',
          required: true,
          description: 'Document type; the .xml suffix is optional.',
          schema: {
            type: 'string',
            enum: [
              'start-list.xml',
              'result-list.xml',
              'course-data.xml',
              'entry-list.xml',
              'start-list',
              'result-list',
              'course-data',
              'entry-list',
            ],
          },
        },
      ],
      responses: {
        200: {
          description: 'IOF XML 3.0 document (StartList, ResultList, CourseData or EntryList)',
          content: { 'application/xml': { schema: { type: 'string', format: 'binary' } } },
        },
        401: okJson('Missing or invalid JWT'),
        403: okJson('The permission for this document is missing'),
        404: okJson('Event not found or unknown document type'),
      },
    },
  },
};
