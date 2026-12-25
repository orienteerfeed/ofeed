import { z } from 'zod';

import { classStatusSchema, dateLikeSchema, sexSchema, startModeSchema } from './common.js';

export const classSchema = z
  .object({
    id: z.number().int(),
    eventId: z.string(),
    externalId: z.string().nullable().optional(),
    name: z.string(),
    startName: z.string().nullable().optional(),
    length: z.number().int().nullable().optional(),
    climb: z.number().int().nullable().optional(),
    controlsCount: z.number().int().nullable().optional(),
    competitorsCount: z.number().int().nullable().optional(),
    maxNumberOfCompetitors: z.number().int().nullable().optional(),
    resultListMode: z.enum(['Default', 'Unordered', 'UnorderedNoTimes']).nullable().optional(),
    startMode: startModeSchema.nullable().optional(),
    startWindowFrom: dateLikeSchema.nullable().optional(),
    startWindowTo: dateLikeSchema.nullable().optional(),
    fee: z.number().nullable().optional(),
    lateEntryFeeDisabled: z.boolean().optional(),
    awardedPlaces: z.number().int().min(1).nullable().optional(),
    currentFee: z.number().nullable().optional(),
    feeNet: z.number().nullable().optional(),
    feeVat: z.number().nullable().optional(),
    minAge: z.number().int().nullable().optional(),
    maxAge: z.number().int().nullable().optional(),
    minTeamMembers: z.number().int().nullable().optional(),
    maxTeamMembers: z.number().int().nullable().optional(),
    sex: sexSchema.optional(),
    status: classStatusSchema.optional(),
  })
  .refine(
    value =>
      !value.startWindowFrom ||
      !value.startWindowTo ||
      new Date(value.startWindowFrom).getTime() < new Date(value.startWindowTo).getTime(),
    { message: 'startWindowFrom must be before startWindowTo.', path: ['startWindowTo'] }
  );

export type Class = z.infer<typeof classSchema>;

/** At most two decimal places, tolerating binary fractions such as 19.99 * 100. */
export function isMoneyAmount(value: number): boolean {
  const minor = value * 100;
  return Number.isFinite(minor) && Math.abs(minor - Math.round(minor)) < 1e-6;
}

export const CLASS_NAME_MAX_LENGTH = 191;

const classNameSchema = z
  .string()
  .trim()
  .min(1, 'Class name is required.')
  .max(CLASS_NAME_MAX_LENGTH, `Class name can have at most ${CLASS_NAME_MAX_LENGTH} characters.`);

/** Settings an organizer can change; an omitted field keeps its value. */
const classSettingsShape = {
  maxNumberOfCompetitors: z.number().int().nonnegative().nullable().optional(),
  minAge: z.number().int().nonnegative().nullable().optional(),
  maxAge: z.number().int().nonnegative().nullable().optional(),
  minTeamMembers: z.number().int().min(1).nullable().optional(),
  maxTeamMembers: z.number().int().min(1).nullable().optional(),
  sex: sexSchema.optional(),
  resultListMode: z.enum(['Default', 'Unordered', 'UnorderedNoTimes']).nullable().optional(),
  startMode: startModeSchema.nullable().optional(),
  /** Physical start the class uses; blank means the only start of the event. */
  startName: z
    .string()
    .trim()
    .max(191)
    .nullable()
    .optional()
    .transform(value => (value === '' ? null : value)),
  awardedPlaces: z.number().int().min(1).nullable().optional(),
  fee: z
    .number()
    .nonnegative()
    .nullable()
    .optional()
    .refine(value => value == null || isMoneyAmount(value), {
      message: 'Class fee can have at most 2 decimal places.',
    }),
  lateEntryFeeDisabled: z.boolean().optional(),
};

interface ClassRanges {
  minAge?: number | null | undefined;
  maxAge?: number | null | undefined;
  minTeamMembers?: number | null | undefined;
  maxTeamMembers?: number | null | undefined;
}

function checkClassRanges(value: ClassRanges, context: z.RefinementCtx): void {
  if (value.minAge != null && value.maxAge != null && value.minAge > value.maxAge) {
    context.addIssue({
      code: 'custom',
      message: 'minAge must be less than or equal to maxAge.',
      path: ['maxAge'],
    });
  }
  if (
    value.minTeamMembers != null &&
    value.maxTeamMembers != null &&
    value.minTeamMembers > value.maxTeamMembers
  ) {
    context.addIssue({
      code: 'custom',
      message: 'minTeamMembers must be less than or equal to maxTeamMembers.',
      path: ['maxTeamMembers'],
    });
  }
}

export const classUpdateInputSchema = z
  .object({
    classId: z.number().int().positive(),
    /** Only for events with data source OFeed; other sources own the name. */
    name: classNameSchema.optional(),
    ...classSettingsShape,
  })
  .superRefine(checkClassRanges);

export type ClassUpdateInput = z.infer<typeof classUpdateInputSchema>;

export const classCreateInputSchema = z
  .object({
    eventId: z.string().trim().min(1),
    name: classNameSchema,
    ...classSettingsShape,
  })
  .superRefine(checkClassRanges);

export type ClassCreateInput = z.infer<typeof classCreateInputSchema>;
