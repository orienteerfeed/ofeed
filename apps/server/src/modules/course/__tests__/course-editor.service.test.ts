import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/pubsub.js', () => ({ publishClassesUpdated: vi.fn() }));
vi.mock('../../../utils/authz.js', () => ({
  requireEventOwnerOrAdmin: vi.fn(async () => ({ userId: 7 })),
}));
vi.mock('../../punch/punch-write.js', () => ({
  eventPunchTransaction: vi.fn(
    async (db: unknown, _eventId: string, work: (tx: unknown) => unknown) => work(db),
  ),
  publishPunchChanges: vi.fn(),
}));
vi.mock('../../operations/readout-result.js', () => ({ reevaluateReadoutsAfter: vi.fn() }));
vi.mock('../../punch/punch.service.js', () => ({ reevaluateCardPunchesAfter: vi.fn() }));

import { publishClassesUpdated } from '../../../lib/pubsub.js';
import { requireEventOwnerOrAdmin } from '../../../utils/authz.js';
import { reevaluateReadoutsAfter } from '../../operations/readout-result.js';
import { publishPunchChanges } from '../../punch/punch-write.js';
import { reevaluateCardPunchesAfter } from '../../punch/punch.service.js';
import {
  createControl,
  createCourse,
  deleteControl,
  deleteCourse,
  getEventCourses,
  updateControl,
  updateCourse,
} from '../course-editor.service.js';

const auth = { isAuthenticated: true, type: 'jwt', userId: 7 } as const;
type Row = Record<string, unknown>;

const step = (controlId: number, controlCode: string, type = 'CONTROL') => ({
  controlId,
  controlCode,
  type,
  legLength: null,
  randomOrder: false,
});

function database(dataSource: string | null = 'OFEED') {
  const controls = [
    { id: 1, code: 'S1', alternativeCode: null, type: 'START', name: null, radio: false },
    { id: 2, code: '31', alternativeCode: null, type: 'CONTROL', name: null, radio: false },
    { id: 3, code: '32', alternativeCode: '132', type: 'CONTROL', name: null, radio: true },
    { id: 4, code: 'F1', alternativeCode: null, type: 'FINISH', name: null, radio: false },
  ];
  let nextId = 100;
  const create = () => vi.fn(async (_args: { data: Row }) => ({ id: nextId++ }));
  return {
    event: { findUnique: vi.fn(async () => ({ dataSource })), update: vi.fn() },
    eventImportState: { updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
    control: {
      create: create(),
      update: vi.fn(),
      delete: vi.fn(),
      findMany: vi.fn(async ({ where }: { where: { type?: string | { in: string[] } } }) =>
        controls.filter(({ type }) =>
          typeof where.type === 'object'
            ? where.type.in.includes(type)
            : where.type === undefined || where.type === type,
        ),
      ),
      findFirst: vi.fn(
        async ({ where }: { where: { id: number } }) =>
          controls.find(({ id, type }) => id === where.id && type === 'CONTROL') ?? null,
      ),
    },
    course: {
      create: create(),
      update: vi.fn(),
      delete: vi.fn(),
      findFirst: vi.fn(
        async ({ where }: { where: { id?: number | object; name?: string } }): Promise<unknown> =>
          where.name === undefined && where.id === 10
            ? {
                name: 'A',
                courseControls: [
                  step(1, 'S1', 'START'),
                  step(2, '31'),
                  step(3, '32'),
                  step(4, 'F1', 'FINISH'),
                ],
                classes: [],
                classVariants: [],
              }
            : where.name === 'B'
            ? { id: 11 }
            : null,
      ),
      findMany: vi.fn(),
    },
    courseControl: {
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
      createMany: vi.fn(),
      findFirst: vi.fn(async (): Promise<unknown> => null),
    },
    class: {
      update: vi.fn(),
      findMany: vi.fn(async () => [
        { id: 1, courseId: 10, courseVariants: [] },
        { id: 2, courseId: 11, courseVariants: [{ courseId: 11 }] },
        { id: 3, courseId: null, courseVariants: [{ courseId: 10 }, { courseId: 12 }] },
        { id: 4, courseId: null, courseVariants: [] },
      ]),
    },
    classCourseVariant: { deleteMany: vi.fn() },
  };
}

const control = { eventId: 'e1', controlId: 2, code: '31', alternativeCode: null, radio: false };
const course = {
  eventId: 'e1',
  courseId: 10,
  name: 'A',
  length: 3200,
  climb: 90,
  controlCodes: ['31', '32'],
  classIds: [1, 3],
};

beforeEach(() => {
  vi.clearAllMocks();
  const run = async (_tx: unknown, _options: unknown, change: () => Promise<void>) => {
    await change();
    return new Map<number, number>();
  };
  vi.mocked(reevaluateReadoutsAfter).mockImplementation(run);
  vi.mocked(reevaluateCardPunchesAfter).mockImplementation(run);
});

describe('editing controls', () => {
  it('sets an alternative code and the radio flag', async () => {
    const db = database();
    vi.mocked(reevaluateReadoutsAfter).mockImplementation(async (_tx, _options, change) => {
      await change();
      return new Map([[70, 1]]);
    });
    await expect(
      updateControl(db as never, auth, { ...control, alternativeCode: ' 131 ', radio: true }),
    ).resolves.toEqual({ id: 2, updatedCompetitors: 1 });
    expect(db.control.update).toHaveBeenCalledWith({
      where: { id: 2 },
      data: { code: '31', alternativeCode: '131', name: null, radio: true, radioManual: true },
    });
    expect(db.courseControl.updateMany).not.toHaveBeenCalled();
    expect(publishPunchChanges).toHaveBeenCalledWith('e1', new Map([[70, 1]]));
    expect(publishClassesUpdated).toHaveBeenCalledWith('e1');
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'control.update', actorId: 7, targetId: '2' }),
    });
    // API clients see a new revision; the same file can be uploaded again.
    expect(db.event.update).toHaveBeenCalledWith({
      where: { id: 'e1' },
      data: { courseDefinitionRevision: { increment: 1 } },
    });
    expect(db.eventImportState.updateMany).toHaveBeenCalledOnce();
  });

  it('renames the code in all courses', async () => {
    const db = database();
    await updateControl(db as never, auth, { ...control, code: '41' });
    expect(db.courseControl.updateMany).toHaveBeenCalledWith({
      where: { controlId: 2, course: { eventId: 'e1' } },
      data: { controlCode: '41' },
    });
  });

  it.each([
    ['a code of another control', { code: '32' }],
    ['an alternative code of another control', { code: '132' }],
    ['an alternative code equal to another code', { alternativeCode: '32' }],
    ['an alternative code used twice', { alternativeCode: '132' }],
  ])('refuses %s', async (_label, patch) => {
    const db = database();
    await expect(updateControl(db as never, auth, { ...control, ...patch })).rejects.toMatchObject({
      errorCode: 'CONTROL_CODE_TAKEN',
    });
    expect(db.control.update).not.toHaveBeenCalled();
    expect(publishClassesUpdated).not.toHaveBeenCalled();
  });

  it.each([{ code: 'A1' }, { code: '0' }, { alternativeCode: '31' }, { alternativeCode: '-5' }])(
    'validates %o before writing',
    async (patch) => {
      const db = database();
      await expect(
        updateControl(db as never, auth, { ...control, ...patch }),
      ).rejects.toMatchObject({ name: 'ValidationError' });
      expect(requireEventOwnerOrAdmin).not.toHaveBeenCalled();
    },
  );

  it('creates a control and deletes an unused one', async () => {
    const db = database();
    await createControl(db as never, auth, { eventId: 'e1', code: '50', name: ' ', radio: true });
    expect(db.control.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          eventId: 'e1',
          type: 'CONTROL',
          code: '50',
          alternativeCode: null,
          name: null,
          radio: true,
          radioManual: true,
        },
      }),
    );
    await deleteControl(db as never, auth, 'e1', 2);
    expect(db.control.delete).toHaveBeenCalledWith({ where: { id: 2 } });
  });

  it('refuses to delete a control of a course, a start or an unknown control', async () => {
    const db = database();
    db.courseControl.findFirst.mockResolvedValue({ course: { name: 'A' } });
    await expect(deleteControl(db as never, auth, 'e1', 2)).rejects.toMatchObject({
      errorCode: 'CONTROL_IN_USE',
    });
    await expect(deleteControl(db as never, auth, 'e1', 1)).rejects.toMatchObject({
      name: 'NotFoundError',
    });
    expect(db.control.delete).not.toHaveBeenCalled();
  });
});

describe('editing courses', () => {
  it('rebuilds the order, creates unknown controls and keeps start and finish', async () => {
    const db = database();
    await updateCourse(db as never, auth, { ...course, controlCodes: ['32', '45', '31', '45'] });
    expect(db.control.create).toHaveBeenCalledTimes(1);
    const { data } = db.courseControl.createMany.mock.calls[0]![0] as { data: Row[] };
    expect(data.map((item) => [item.sequence, item.controlCode, item.controlId])).toEqual([
      [1, 'S1', 1],
      [2, '32', 3],
      [3, '45', 100],
      [4, '31', 2],
      [5, '45', 100],
      [6, 'F1', 4],
    ]);
    expect(db.course.update).toHaveBeenCalledWith({
      where: { id: 10 },
      data: { name: 'A', length: 3200, climb: 90, controlsCount: 4 },
    });
  });

  it('does not rewrite the controls when only the settings change', async () => {
    const db = database();
    await updateCourse(db as never, auth, { ...course, name: 'Long' });
    expect(db.courseControl.deleteMany).not.toHaveBeenCalled();
    expect(db.course.update).toHaveBeenCalledOnce();
  });

  it('assigns exactly the chosen classes and keeps other variants', async () => {
    const db = database();
    const metrics = { length: 3200, climb: 90, controlsCount: 2 };
    await updateCourse(db as never, auth, { ...course, classIds: [2, 3] });
    const updates = new Map(
      db.class.update.mock.calls.map(([args]) => [args.where.id, args.data] as const),
    );
    expect(updates.get(1)).toEqual({
      courseId: null,
      length: null,
      climb: null,
      controlsCount: null,
    });
    expect(updates.get(2)).toEqual({ courseId: 10, ...metrics });
    expect(db.classCourseVariant.deleteMany).toHaveBeenCalledWith({ where: { classId: 2 } });
    // Class 3 runs two variants and stays as it was; class 4 is not concerned.
    expect([...updates.keys()].sort()).toEqual([1, 2]);
  });

  it('takes one variant from a class and leaves the other as its course', async () => {
    const db = database();
    await updateCourse(db as never, auth, { ...course, classIds: [1] });
    expect(db.classCourseVariant.deleteMany).toHaveBeenCalledWith({
      where: { classId: 3, courseId: 10 },
    });
    expect(db.class.update).toHaveBeenCalledWith({
      where: { id: 3 },
      data: expect.objectContaining({ courseId: 12 }),
    });
  });

  it('creates a course between the start and the finish of the event', async () => {
    const db = database();
    await createCourse(db as never, auth, { ...course, name: 'C', classIds: [4] });
    const { data } = db.courseControl.createMany.mock.calls[0]![0] as { data: Row[] };
    expect(data.map((item) => item.controlCode)).toEqual(['S1', '31', '32', 'F1']);
    expect(db.class.update).toHaveBeenCalledWith({
      where: { id: 4 },
      data: expect.objectContaining({ courseId: 100 }),
    });
  });

  it.each([
    ['COURSE_NAME_TAKEN', { name: 'B' }],
    ['CONTROL_CODE_TAKEN', { controlCodes: ['31', '132'] }],
    ['CONTROL_CODE_INVALID', { controlCodes: ['31', 'F1'] }],
    ['CONTROL_CODE_INVALID', { controlCodes: ['31', 'A7'] }],
  ])('refuses with %s', async (errorCode, patch) => {
    const db = database();
    await expect(updateCourse(db as never, auth, { ...course, ...patch })).rejects.toMatchObject({
      errorCode,
    });
    expect(db.courseControl.createMany).not.toHaveBeenCalled();
  });

  it('refuses a control that follows itself and a class of another event', async () => {
    const db = database();
    await expect(
      updateCourse(db as never, auth, { ...course, controlCodes: ['31', '31'] }),
    ).rejects.toMatchObject({ name: 'ValidationError' });
    await expect(
      updateCourse(db as never, auth, { ...course, classIds: [999] }),
    ).rejects.toMatchObject({ name: 'NotFoundError' });
  });

  it('deletes only a course without classes', async () => {
    const db = database();
    await deleteCourse(db as never, auth, 'e1', 10);
    expect(db.course.delete).toHaveBeenCalledWith({ where: { id: 10 } });

    db.course.delete.mockClear();
    db.course.findFirst.mockResolvedValue({
      name: 'A',
      classes: [{ name: 'D21' }],
      classVariants: [],
    });
    await expect(deleteCourse(db as never, auth, 'e1', 10)).rejects.toMatchObject({
      errorCode: 'COURSE_IN_USE',
    });
    expect(db.course.delete).not.toHaveBeenCalled();
  });
});

describe('access', () => {
  it.each(['ORIS', 'QUICKEVENT', 'MEOS', 'IOF_XML', null])(
    'refuses changes in an event with data source %s',
    async (source) => {
      const db = database(source);
      await expect(updateControl(db as never, auth, control)).rejects.toMatchObject({
        errorCode: 'DATA_SOURCE_MISMATCH',
      });
      await expect(createCourse(db as never, auth, course)).rejects.toMatchObject({
        errorCode: 'DATA_SOURCE_MISMATCH',
      });
      expect(db.control.update).not.toHaveBeenCalled();
      expect(db.course.create).not.toHaveBeenCalled();
    },
  );

  it('lets only the owner or an administrator read courses', async () => {
    vi.mocked(requireEventOwnerOrAdmin).mockRejectedValueOnce(new Error('Forbidden'));
    const db = database();
    await expect(getEventCourses(db as never, auth, 'e1')).rejects.toThrow('Forbidden');
    expect(db.course.findMany).not.toHaveBeenCalled();
  });

  it('lists courses with their classes and controls with their courses', async () => {
    const db = database();
    const item = (id: number, name: string, controlId: number, code: string) => ({
      id,
      name,
      length: null,
      climb: null,
      classes: [{ id: 1 }],
      classVariants: [{ classId: 1 }, { classId: 3 }],
      courseControls: [step(1, 'S1', 'START'), step(controlId, code)],
    });
    db.course.findMany.mockResolvedValue([item(11, 'T10', 2, '31'), item(10, 'T2', 2, '31')]);
    const data = await getEventCourses(db as never, auth, 'e1');
    expect(data.courses.map((row) => [row.name, row.controlCodes, row.classIds])).toEqual([
      ['T2', ['31'], [1, 3]],
      ['T10', ['31'], [1, 3]],
    ]);
    expect(data.controls.map((row) => [row.code, row.courseNames])).toEqual([
      ['31', ['T2', 'T10']],
      ['32', []],
    ]);
  });
});
