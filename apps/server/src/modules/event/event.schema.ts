import { z } from '@hono/zod-openapi';
import { updateCompetitorSchema } from '../../utils/validateCompetitor.js';
import {
  processedBySourceSchema,
  protocolProcessedByTypeSchema,
} from '../changelog/changelog.schema.js';

export const eventIdParamsSchema = z.object({
  eventId: z.string().min(1),
});

export const eventRentalCardParamsSchema = z.object({
  eventId: z.string().min(1),
  cardNumber: z.coerce.number().int().positive(),
});

export const updateEventRentalCardReturnedBodySchema = z.object({
  returned: z.boolean(),
});

export const eventSlugMinLength = 6;
export const eventSlugMaxLength = 64;
export const eventSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const eventGeneratedIdSlugPattern = /^c[a-z0-9]{24}$/;
export const reservedEventSlugs = new Set([
  'admin',
  'api',
  'auth',
  'generate-password',
  'import',
  'new',
  'ofeed',
  'report',
  'settings',
  'slug-availability',
]);

export const eventSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(eventSlugMinLength)
  .max(eventSlugMaxLength)
  .regex(eventSlugPattern)
  .refine((slug) => !eventGeneratedIdSlugPattern.test(slug), {
    message: 'Slug cannot use the generated event ID format.',
  })
  .refine((slug) => !reservedEventSlugs.has(slug), {
    message: 'Slug is reserved.',
  });

export const eventSlugAvailabilityQuerySchema = z.object({
  slug: z.string().trim().min(1),
  eventId: z.string().trim().min(1).optional(),
});

export const updateEventSlugBodySchema = z.object({
  slug: z
    .union([eventSlugSchema, z.literal(''), z.null()])
    .optional()
    .transform((value) => (value === '' ? null : value)),
});

export const eventCompetitorParamsSchema = z.object({
  eventId: z.string().min(1),
  competitorId: z.string().regex(/^\d+$/),
});

export const eventProtocolParamsSchema = z.object({
  eventId: z.string().min(1),
  protocolId: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(4_294_967_295)),
});

export const markProtocolProcessedBodySchema = z
  .object({
    processed: z.boolean().default(true),
    processedByType: protocolProcessedByTypeSchema.optional(),
    processedBySource: processedBySourceSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (
      value.processed &&
      value.processedByType &&
      value.processedByType !== 'USER' &&
      !value.processedBySource
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'processedBySource is required for integration and system processing.',
        path: ['processedBySource'],
      });
    }
  });

export const eventCompetitorExternalParamsSchema = z.object({
  eventId: z.string().min(1),
  competitorExternalId: z.string().min(1),
});

export const changelogQuerySchema = z.object({
  since: z.string().datetime({ offset: true }).optional(),
  origin: z.enum(['START', 'FINISH', 'IT', 'OFFICE']).optional(),
  group: z.stringbool().optional(),
  classId: z.string().regex(/^\d+$/).optional(),
});

export const generatePasswordBodySchema = z.object({
  eventId: z.string().min(1),
});

export const stateChangeBodySchema = z.object({
  origin: z.enum(['START']),
  status: z.enum(['Inactive', 'Active', 'DidNotStart', 'Cancelled', 'LateStart']),
});

export const externalEventProviderSchema = z.enum(['ORIS', 'EVENTOR']);
export const eventFilterSchema = z.enum(['ALL', 'TODAY', 'UPCOMING', 'RECENT']);

export const eventsInputSchema = z.object({
  filter: eventFilterSchema.nullable().optional(),
  sportId: z.number().int().nullable().optional(),
  search: z.string().nullable().optional(),
  first: z.number().int().nullable().optional(),
  after: z.string().nullable().optional(),
});

export const eventImportSearchBodySchema = z.object({
  provider: externalEventProviderSchema,
  query: z.string().trim().min(2).max(255),
  apiKey: z.string().trim().min(1).max(255).optional(),
  limit: z.coerce.number().int().min(1).max(20).optional(),
});

export const eventImportPreviewBodySchema = z.object({
  provider: externalEventProviderSchema,
  externalEventId: z.string().trim().min(1).max(128),
  apiKey: z.string().trim().min(1).max(255).optional(),
});

export const eventOfficialResultsSyncBodySchema = z.object({
  apiKey: z.string().trim().min(1).max(255).optional(),
});

export const externalCompetitorUpdateBodySchema = updateCompetitorSchema
  .extend({
    useExternalId: z.boolean(),
    classExternalId: z.string().max(191).optional().nullable(),
  })
  .refine((value) => !(value.classId && value.classExternalId), {
    message: 'Only one of classId or classExternalId should be provided, not both.',
    path: ['classId'],
  });

const connectionCheckClassSchema = z
  .object({
    ref: z.string().trim().min(1).max(100).optional(),
    id: z.coerce.number().int().positive().optional(),
    externalId: z.string().trim().min(1).max(191).optional(),
  })
  .refine((value) => value.id !== undefined || value.externalId !== undefined, {
    message: 'Either id or externalId must be provided.',
    path: ['id'],
  });

const connectionCheckCompetitorSchema = z
  .object({
    ref: z.string().trim().min(1).max(100).optional(),
    id: z.coerce.number().int().positive().optional(),
    externalId: z.string().trim().min(1).max(191).optional(),
    classId: z.coerce.number().int().positive().optional(),
    classExternalId: z.string().trim().min(1).max(191).optional(),
  })
  .refine((value) => value.id !== undefined || value.externalId !== undefined, {
    message: 'Either id or externalId must be provided.',
    path: ['id'],
  });

export const eventConnectionCheckBodySchema = z.object({
  classes: z.array(connectionCheckClassSchema).default([]),
  competitors: z.array(connectionCheckCompetitorSchema).default([]),
});

export type EventIdParams = z.infer<typeof eventIdParamsSchema>;
export type EventRentalCardParams = z.infer<typeof eventRentalCardParamsSchema>;
export type UpdateEventRentalCardReturnedBody = z.infer<
  typeof updateEventRentalCardReturnedBodySchema
>;
export type EventSlugAvailabilityQuery = z.infer<typeof eventSlugAvailabilityQuerySchema>;
export type UpdateEventSlugBody = z.infer<typeof updateEventSlugBodySchema>;
export type EventCompetitorParams = z.infer<typeof eventCompetitorParamsSchema>;
export type EventCompetitorExternalParams = z.infer<typeof eventCompetitorExternalParamsSchema>;
export type ProtocolProcessedByType = z.infer<typeof protocolProcessedByTypeSchema>;
export type MarkProtocolProcessedBody = z.infer<typeof markProtocolProcessedBodySchema>;
export type ChangelogQuery = z.infer<typeof changelogQuerySchema>;
export type GeneratePasswordBody = z.infer<typeof generatePasswordBodySchema>;
export type StateChangeBody = z.infer<typeof stateChangeBodySchema>;
export type ExternalEventProvider = z.infer<typeof externalEventProviderSchema>;
export type EventFilter = z.infer<typeof eventFilterSchema>;
export type EventsInput = z.infer<typeof eventsInputSchema>;
export type EventImportSearchBody = z.infer<typeof eventImportSearchBodySchema>;
export type EventImportPreviewBody = z.infer<typeof eventImportPreviewBodySchema>;
export type EventOfficialResultsSyncBody = z.infer<typeof eventOfficialResultsSyncBodySchema>;
export type ExternalCompetitorUpdateBody = z.infer<typeof externalCompetitorUpdateBodySchema>;
export type EventConnectionCheckBody = z.infer<typeof eventConnectionCheckBodySchema>;
