import { z } from '@hono/zod-openapi';
import { eventDataSourceSchema } from '@repo/shared';

export const eventWriteSchema = z
  .object({
    sportId: z.coerce.number().int().min(1),
    name: z.string().min(1).max(255),
    date: z.string().min(1),
    timezone: z.string().min(1),
    organizer: z.string().min(1).max(255),
    location: z.string().min(1).max(255),
    latitude: z.coerce.number().min(-90).max(90).optional().nullable(),
    longitude: z.coerce.number().min(-180).max(180).optional().nullable(),
    zeroTime: z
      .string()
      .min(1)
      .regex(
        /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/,
        'Invalid zero time. Expected HH:mm or HH:mm:ss.',
      ),
    discipline: z
      .enum([
        'SPRINT',
        'MIDDLE',
        'LONG',
        'ULTRALONG',
        'NIGHT',
        'KNOCKOUT_SPRINT',
        'RELAY',
        'SPRINT_RELAY',
        'TEAMS',
        'OTHER',
      ])
      .optional(),
    timingPrecision: z.enum(['SECONDS', 'TENTHS', 'HUNDREDTHS']).optional(),
    published: z.boolean().optional(),
    ranking: z.boolean().optional(),
    eventFormat: z.enum(['Standard', 'ScoreO']).optional(),
    defaultStartMode: z
      .enum(['StartList', 'MassStart', 'PursuitStart', 'WaveStart', 'FreeStart'])
      .optional(),
    coefRanking: z.coerce.number().optional().nullable(),
    countryCode: z.string().min(2).max(2).optional(),
    country: z.string().min(2).max(2).optional(),
    externalSource: z.enum(['ORIS', 'EVENTOR']).optional().nullable(),
    externalEventId: z.string().min(1).max(128).optional().nullable(),
    entriesOpenAt: z.string().datetime({ offset: true }).optional().nullable(),
    entriesCloseAt: z.string().datetime({ offset: true }).optional().nullable(),
    currency: z.string().length(3).optional(),
    vatPayer: z.boolean().optional(),
    vatRate: z.coerce.number().min(0).max(100).optional().nullable(),
    lateEntryFeePercent: z.coerce.number().min(0).max(999.99).optional().nullable(),
    splitPublicationMode: z
      .enum(['UNRESTRICTED', 'LAST_START', 'SCHEDULED', 'DISABLED'])
      .optional(),
    splitPublicationAt: z.string().datetime({ offset: true }).optional().nullable(),
    resultsOfficialManuallySetAt: z.string().datetime({ offset: true }).optional().nullable(),
    // Create only (ADR 0022); updates ignore it, the source changes through
    // the GraphQL mutation setEventDataSource.
    dataSource: eventDataSourceSchema.optional(),
  })
  .refine((value) => Boolean(value.externalSource) === Boolean(value.externalEventId), {
    message: 'externalSource and externalEventId must be provided together.',
    path: ['externalSource'],
  })
  .refine(
    (value) =>
      !value.entriesOpenAt ||
      !value.entriesCloseAt ||
      new Date(value.entriesOpenAt).getTime() <= new Date(value.entriesCloseAt).getTime(),
    {
      message: 'entriesCloseAt must be greater than or equal to entriesOpenAt.',
      path: ['entriesCloseAt'],
    },
  )
  .refine(
    (value) =>
      value.splitPublicationMode !== 'SCHEDULED' ||
      Boolean(value.splitPublicationAt && value.splitPublicationAt.trim().length > 0),
    {
      message: 'splitPublicationAt is required when splitPublicationMode is SCHEDULED.',
      path: ['splitPublicationAt'],
    },
  )
  .refine(
    (value) =>
      !value.resultsOfficialManuallySetAt || (!value.externalSource && !value.externalEventId),
    {
      message:
        'resultsOfficialManuallySetAt can only be set for local events without external provider.',
      path: ['resultsOfficialManuallySetAt'],
    },
  )
  .passthrough();

export type EventWrite = z.infer<typeof eventWriteSchema>;

export default eventWriteSchema;
