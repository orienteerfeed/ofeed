import { builder } from '../../graphql/builder.js';
import { rethrowAuthzOrError } from '../../graphql/errors.js';
import {
  createControl,
  createCourse,
  deleteControl,
  deleteCourse,
  getEventCourses,
  updateControl,
  updateCourse,
  type CourseEditResult,
  type EventCourse,
  type EventCourseControl,
  type EventCourses,
} from './course-editor.service.js';

const EventCourseControlRef = builder
  .objectRef<EventCourseControl>('EventCourseControl')
  .implement({
    fields: (t) => ({
      id: t.exposeInt('id'),
      code: t.exposeString('code'),
      alternativeCode: t.exposeString('alternativeCode', {
        nullable: true,
        description: 'Code of a replacement unit; its punches count as punches of `code`.',
      }),
      name: t.exposeString('name', { nullable: true }),
      radio: t.exposeBoolean('radio'),
      courseNames: t.exposeStringList('courseNames'),
    }),
  });

const EventCourseRef = builder.objectRef<EventCourse>('EventCourse').implement({
  fields: (t) => ({
    id: t.exposeInt('id'),
    name: t.exposeString('name'),
    length: t.exposeFloat('length', { nullable: true }),
    climb: t.exposeFloat('climb', { nullable: true }),
    controlCodes: t.exposeStringList('controlCodes', {
      description: 'Codes in running order, without the start and the finish.',
    }),
    classIds: t.exposeIntList('classIds'),
  }),
});

const EventCoursesRef = builder.objectRef<EventCourses>('EventCourses').implement({
  fields: (t) => ({
    controls: t.field({ type: [EventCourseControlRef], resolve: (data) => data.controls }),
    courses: t.field({ type: [EventCourseRef], resolve: (data) => data.courses }),
  }),
});

const CourseEditResultRef = builder.objectRef<CourseEditResult>('CourseEditResult').implement({
  fields: (t) => ({
    id: t.exposeInt('id'),
    updatedCompetitors: t.exposeInt('updatedCompetitors', {
      description: 'Competitors whose result or splits changed with the new definition.',
    }),
  }),
});

const ControlCreateInputRef = builder.inputType('ControlCreateInput', {
  fields: (t) => ({
    eventId: t.string({ required: true }),
    code: t.string({ required: true }),
    alternativeCode: t.string(),
    name: t.string(),
    radio: t.boolean({ required: true }),
  }),
});

const ControlUpdateInputRef = builder.inputType('ControlUpdateInput', {
  fields: (t) => ({
    eventId: t.string({ required: true }),
    controlId: t.int({ required: true }),
    code: t.string({ required: true }),
    alternativeCode: t.string(),
    name: t.string(),
    radio: t.boolean({ required: true }),
  }),
});

const CourseCreateInputRef = builder.inputType('CourseCreateInput', {
  fields: (t) => ({
    eventId: t.string({ required: true }),
    name: t.string({ required: true }),
    length: t.int(),
    climb: t.int(),
    controlCodes: t.stringList({ required: true }),
    classIds: t.intList({ required: true }),
  }),
});

const CourseUpdateInputRef = builder.inputType('CourseUpdateInput', {
  fields: (t) => ({
    eventId: t.string({ required: true }),
    courseId: t.int({ required: true }),
    name: t.string({ required: true }),
    length: t.int(),
    climb: t.int(),
    controlCodes: t.stringList({ required: true }),
    classIds: t.intList({ required: true }),
  }),
});

builder.queryFields((t) => ({
  eventCourses: t.field({
    type: EventCoursesRef,
    description: 'Courses and controls of an event for its owner.',
    args: { eventId: t.arg.string({ required: true }) },
    resolve: (_root, { eventId }, context) =>
      getEventCourses(context.prisma, context.auth, eventId).catch((err: unknown) =>
        rethrowAuthzOrError(err, 'Failed to load courses'),
      ),
  }),
}));

builder.mutationFields((t) => ({
  controlCreate: t.field({
    type: CourseEditResultRef,
    description: 'Creates a control of an event with the data source OFeed.',
    args: { input: t.arg({ type: ControlCreateInputRef, required: true }) },
    resolve: (_root, { input }, context) =>
      createControl(context.prisma, context.auth, input).catch((err: unknown) =>
        rethrowAuthzOrError(err, 'Failed to create control'),
      ),
  }),
  controlUpdate: t.field({
    type: CourseEditResultRef,
    description:
      'Changes the codes, name and radio flag of a control and re-evaluates stored readouts.',
    args: { input: t.arg({ type: ControlUpdateInputRef, required: true }) },
    resolve: (_root, { input }, context) =>
      updateControl(context.prisma, context.auth, input).catch((err: unknown) =>
        rethrowAuthzOrError(err, 'Failed to update control'),
      ),
  }),
  controlDelete: t.field({
    type: CourseEditResultRef,
    args: {
      eventId: t.arg.string({ required: true }),
      controlId: t.arg.int({ required: true }),
    },
    resolve: (_root, { eventId, controlId }, context) =>
      deleteControl(context.prisma, context.auth, eventId, controlId).catch((err: unknown) =>
        rethrowAuthzOrError(err, 'Failed to delete control'),
      ),
  }),
  courseCreate: t.field({
    type: CourseEditResultRef,
    description: 'Creates a course of an event with the data source OFeed.',
    args: { input: t.arg({ type: CourseCreateInputRef, required: true }) },
    resolve: (_root, { input }, context) =>
      createCourse(context.prisma, context.auth, {
        ...input,
        length: input.length ?? null,
        climb: input.climb ?? null,
      }).catch((err: unknown) => rethrowAuthzOrError(err, 'Failed to create course')),
  }),
  courseUpdate: t.field({
    type: CourseEditResultRef,
    description: 'Changes a course and re-evaluates stored readouts.',
    args: { input: t.arg({ type: CourseUpdateInputRef, required: true }) },
    resolve: (_root, { input }, context) =>
      updateCourse(context.prisma, context.auth, {
        ...input,
        length: input.length ?? null,
        climb: input.climb ?? null,
      }).catch((err: unknown) => rethrowAuthzOrError(err, 'Failed to update course')),
  }),
  courseDelete: t.field({
    type: CourseEditResultRef,
    args: {
      eventId: t.arg.string({ required: true }),
      courseId: t.arg.int({ required: true }),
    },
    resolve: (_root, { eventId, courseId }, context) =>
      deleteCourse(context.prisma, context.auth, eventId, courseId).catch((err: unknown) =>
        rethrowAuthzOrError(err, 'Failed to delete course'),
      ),
  }),
}));
