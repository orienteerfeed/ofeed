import { z } from '@hono/zod-openapi';

const id = z.string().trim().min(1).max(64);
const name = z.string().trim().min(1).max(128);
const code = z.string().trim().min(1).max(32);
const unit = z.enum(['PX', 'MM']);
const type = z.enum(['CONTROL', 'START', 'FINISH', 'CROSSING_POINT', 'END_OF_MARKED_ROUTE']);
const quantity = z.number().int().min(0).max(2147483647);
const teamSize = z.number().int().min(1).max(2147483647);
const distance = z.number().nonnegative();

export const courseMapSchema = z.strictObject({
  externalId: id,
  scale: z.number().positive().nullable().optional(),
  bounds: z
    .strictObject({
      topLeftX: z.number(),
      topLeftY: z.number(),
      bottomRightX: z.number(),
      bottomRightY: z.number(),
    })
    .nullable()
    .optional(),
  unit,
  rendering: z
    .strictObject({
      name: name.optional(),
      assetId: id.optional(),
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
      originX: z.number().optional(),
      originY: z.number().optional(),
      xDirection: z.enum(['left', 'right']),
      yDirection: z.enum(['up', 'down']),
      georeference: z
        .strictObject({
          crs: z.string().min(1).max(40),
          affine: z.tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.number()]),
        })
        .optional(),
    })
    .nullable()
    .optional(),
});

export const coursePointSchema = z.strictObject({
  code,
  type,
  name: name.nullable().optional(),
  description: z.string().max(4000).nullable().optional(),
  radio: z.boolean().optional(),
  gps: z
    .strictObject({
      lat: z.number().min(-90).max(90),
      lon: z.number().min(-180).max(180),
      altitude: z.number().nullable().optional(),
    })
    .nullable()
    .optional(),
  positions: z
    .array(
      z.strictObject({
        mapExternalId: id,
        x: z.number(),
        y: z.number(),
      }),
    )
    .max(32)
    .optional(),
});

const step = z.strictObject({
  code,
  mapText: z.string().max(32).optional(),
  mapTextPosition: z.strictObject({ x: z.number(), y: z.number(), unit }).optional(),
  legLength: distance.optional(),
  score: distance.optional(),
  randomOrder: z.boolean().optional(),
  specialInstruction: z
    .enum([
      'NONE',
      'TAPED_ROUTE',
      'FUNNEL_TAPED_ROUTE',
      'MANDATORY_CROSSING_POINT',
      'MANDATORY_OUT_OF_BOUNDS_AREA_PASSAGE',
    ])
    .optional(),
  tapedRouteLength: distance.optional(),
});

export const courseDefinitionSchema = z.strictObject({
  externalId: id,
  name,
  family: name.nullable().optional(),
  mapExternalId: id.nullable().optional(),
  length: distance.nullable().optional(),
  climb: distance.nullable().optional(),
  controls: z.array(step).min(2).max(300),
});

const classSettings = z.strictObject({
  resultListMode: z.enum(['Default', 'Unordered', 'UnorderedNoTimes']).nullable().optional(),
  startMode: z
    .enum(['StartList', 'MassStart', 'PursuitStart', 'WaveStart', 'FreeStart'])
    .nullable()
    .optional(),
  startName: name.nullable().optional(),
  startWindowFrom: z.iso.datetime({ offset: true }).nullable().optional(),
  startWindowTo: z.iso.datetime({ offset: true }).nullable().optional(),
  fee: z
    .string()
    .regex(/^\d{1,8}(\.\d{1,2})?$/)
    .nullable()
    .optional(),
  lateEntryFeeDisabled: z.boolean().optional(),
  maxNumberOfCompetitors: quantity.nullable().optional(),
  minAge: quantity.nullable().optional(),
  maxAge: quantity.nullable().optional(),
  minTeamMembers: teamSize.nullable().optional(),
  maxTeamMembers: teamSize.nullable().optional(),
  sex: z.enum(['B', 'M', 'F']).optional(),
  awardedPlaces: z.number().int().min(0).max(32767).nullable().optional(),
});

export const courseClassSchema = z.strictObject({
  externalId: id,
  iofExternalId: id.optional(),
  name,
  courseExternalIds: z.array(id).max(100).optional(),
  settings: classSettings.optional(),
});

const source = z.string().regex(/^[a-z][a-z0-9-]{0,62}$/);

export const courseImportSchema = z
  .strictObject({
    source,
    mode: z.enum(['merge', 'sync']).default('merge'),
    revision: quantity.optional(),
    dryRun: z.boolean().default(false),
    allowEmpty: z.boolean().default(false),
    maps: z.array(courseMapSchema).max(50).default([]),
    controls: z.array(coursePointSchema).max(1500).default([]),
    courses: z.array(courseDefinitionSchema).max(300).default([]),
    classes: z.array(courseClassSchema).max(500).default([]),
  })
  .superRefine((data, ctx) => {
    if (data.mode === 'sync' && !data.allowEmpty && data.courses.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['courses'],
        message: 'Empty sync requires allowEmpty.',
      });
    }
    if (data.mode === 'sync' && data.revision === undefined) {
      ctx.addIssue({ code: 'custom', path: ['revision'], message: 'Sync requires a revision.' });
    }
    if (data.courses.reduce((total, course) => total + course.controls.length, 0) > 8000) {
      ctx.addIssue({ code: 'custom', path: ['courses'], message: 'Too many course points.' });
    }
  });

export const coursePutSchema = z.strictObject({
  source,
  course: courseDefinitionSchema.omit({ externalId: true }),
});
export const courseDeleteSchema = z.strictObject({ source });
export const courseIdSchema = id;
export type CourseImport = z.infer<typeof courseImportSchema>;
