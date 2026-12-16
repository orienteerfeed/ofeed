import { z } from 'zod';

/** Synchronization modes (ADR 0021, `@repo/event-core` SYNC_MODES). */
export const externalSyncModeSchema = z.enum([
  'CREATE_ONLY',
  'CREATE_AND_UPDATE',
  'CREATE_AND_ARCHIVE',
  'FULL',
]);

/** Synchronized record kinds; ids are unique only within one kind. */
export const externalSyncEntitySchema = z.enum(['EVENT', 'CLASS', 'COMPETITOR']);

export const externalSyncResolutionSchema = z
  .object({
    entity: externalSyncEntitySchema.default('COMPETITOR'),
    externalId: z.string().trim().min(1).max(64),
    field: z.string().trim().min(1).max(64),
    choose: z.enum(['LOCAL', 'INCOMING']),
  })
  .strict();

export const externalSyncPreviewBodySchema = z
  .object({
    provider: z.literal('ORIS'),
    mode: externalSyncModeSchema,
    resolutions: z.array(externalSyncResolutionSchema).max(5000).default([]),
  })
  .strict();

export const externalSyncApplyBodySchema = externalSyncPreviewBodySchema
  .extend({
    /** Hash of the preview the organizer confirmed. */
    planHash: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .strict();

export type ExternalSyncMode = z.infer<typeof externalSyncModeSchema>;
export type ExternalSyncEntity = z.infer<typeof externalSyncEntitySchema>;
export type ExternalSyncResolution = z.input<typeof externalSyncResolutionSchema>;
export type ExternalSyncPreviewBody = z.infer<typeof externalSyncPreviewBodySchema>;
export type ExternalSyncApplyBody = z.infer<typeof externalSyncApplyBodySchema>;
