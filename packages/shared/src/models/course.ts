import { z } from 'zod';

export const COURSE_NAME_MAX_LENGTH = 128;
export const CONTROL_NAME_MAX_LENGTH = 128;
export const COURSE_MAX_CONTROLS = 500;

/** Code of a timing unit as stored in a card: a positive whole number. */
export const CONTROL_CODE_PATTERN = /^[1-9]\d{0,8}$/;

const controlCodeSchema = z
  .string()
  .trim()
  .regex(CONTROL_CODE_PATTERN, 'A control code must be a positive whole number.');

const blankToNull = (value: string | null | undefined) => value?.trim() || null;

const controlShape = {
  code: controlCodeSchema,
  /** Replacement unit: its punches count as punches of `code`. */
  alternativeCode: z.string().nullish().transform(blankToNull).pipe(controlCodeSchema.nullable()),
  name: z.string().max(CONTROL_NAME_MAX_LENGTH).nullish().transform(blankToNull),
  radio: z.boolean(),
};

const differentCodes = (value: { code: string; alternativeCode?: string | null | undefined }) =>
  value.code !== value.alternativeCode;
const differentCodesIssue = {
  message: 'The alternative code must differ from the control code.',
  path: ['alternativeCode'],
};

export const controlCreateInputSchema = z
  .object({ eventId: z.string().trim().min(1), ...controlShape })
  .refine(differentCodes, differentCodesIssue);
export type ControlCreateInput = z.infer<typeof controlCreateInputSchema>;

export const controlUpdateInputSchema = z
  .object({
    eventId: z.string().trim().min(1),
    controlId: z.number().int().positive(),
    ...controlShape,
  })
  .refine(differentCodes, differentCodesIssue);
export type ControlUpdateInput = z.infer<typeof controlUpdateInputSchema>;

const courseShape = {
  name: z
    .string()
    .trim()
    .min(1, 'Course name is required.')
    .max(
      COURSE_NAME_MAX_LENGTH,
      `Course name can have at most ${COURSE_NAME_MAX_LENGTH} characters.`
    ),
  /** Metres. */
  length: z.number().int().positive().max(1_000_000).nullable(),
  climb: z.number().int().nonnegative().max(100_000).nullable(),
  /** Codes in running order, without the start and the finish. */
  controlCodes: z
    .array(z.string().trim().min(1).max(32))
    .max(COURSE_MAX_CONTROLS)
    .refine(codes => codes.every((code, index) => code !== codes[index - 1]), {
      message: 'The same control cannot follow itself.',
    }),
  /** All classes that run this course. */
  classIds: z.array(z.number().int().positive()).max(1000),
};

export const courseCreateInputSchema = z.object({
  eventId: z.string().trim().min(1),
  ...courseShape,
});
export type CourseCreateInput = z.infer<typeof courseCreateInputSchema>;

export const courseUpdateInputSchema = z.object({
  eventId: z.string().trim().min(1),
  courseId: z.number().int().positive(),
  ...courseShape,
});
export type CourseUpdateInput = z.infer<typeof courseUpdateInputSchema>;
