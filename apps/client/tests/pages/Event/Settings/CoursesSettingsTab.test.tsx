import type { MockLink } from '@apollo/client/testing';
import { MockedProvider } from '@apollo/client/testing/react';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  controlFormInput,
  controlFormValues,
  courseFormInput,
  courseFormValues,
  newControlCodes,
  parseControlCodes,
  validateControlForm,
  validateCourseForm,
  type ControlRow,
  type CourseRow,
} from '@/pages/Event/Settings/course-form';
import {
  CONTROL_UPDATE,
  COURSE_CREATE,
  EVENT_COURSES,
} from '@/pages/Event/Settings/courses.gql';
import { CoursesSettingsTab } from '@/pages/Event/Settings/CoursesSettingsTab';
import { toast } from '@/utils/toast';

vi.mock('react-i18next', async () => {
  const { translate } = await import('../../Organizer/i18n-mock');
  return { useTranslation: () => ({ t: translate }) };
});
vi.mock('@/utils/toast', () => ({ toast: vi.fn() }));

const K = 'Pages.Event.Settings.CourseEditor';
const control = (
  id: number,
  code: string,
  patch: Partial<ControlRow> = {}
): ControlRow => ({
  id,
  code,
  alternativeCode: null,
  name: null,
  radio: false,
  courseNames: ['A'],
  ...patch,
});
const controls = [
  control(1, '31'),
  control(2, '32', { alternativeCode: '132' }),
];
const courseA: CourseRow = {
  id: 10,
  name: 'A',
  length: 3200,
  climb: null,
  controlCodes: ['31', '32'],
  classIds: [1],
};

describe('course form', () => {
  const validate = (patch: Partial<ReturnType<typeof courseFormValues>>) =>
    validateCourseForm(
      { ...courseFormValues(courseA), ...patch },
      { otherNames: ['B'], controls }
    );

  it('reads codes written in the usual ways', () => {
    expect(parseControlCodes(' 31, 32;33\n34-35 – 31 ')).toEqual([
      '31',
      '32',
      '33',
      '34',
      '35',
      '31',
    ]);
    expect(newControlCodes('31 45 45 A1', controls)).toEqual(['45']);
  });

  it('round-trips a stored course', () => {
    expect(validate({})).toEqual({});
    expect(courseFormInput(courseFormValues(courseA))).toEqual({
      name: 'A',
      length: 3200,
      climb: null,
      controlCodes: ['31', '32'],
      classIds: [1],
    });
  });

  it('names every invalid field with the codes concerned', () => {
    expect(
      validate({ name: ' b ', length: '0', climb: '1.5', controls: '31 132' })
    ).toEqual({
      name: { key: 'NameTaken' },
      length: { key: 'LengthInvalid' },
      climb: { key: 'ClimbInvalid' },
      controls: { key: 'CodesAlternative', codes: '132' },
    });
    expect(validate({ name: ' ', controls: '31 A1 0' })).toEqual({
      name: { key: 'NameRequired' },
      controls: { key: 'CodesInvalid', codes: 'A1, 0' },
    });
    expect(validate({ controls: '31 31 32' }).controls).toEqual({
      key: 'CodesRepeated',
      codes: '31',
    });
  });
});

describe('control form', () => {
  const validate = (code: string, alternativeCode = '') =>
    validateControlForm(
      { ...controlFormValues(null), code, alternativeCode },
      controls
    );

  it('accepts a free code and checks it against codes of both kinds', () => {
    expect(validate('33', '133')).toEqual({});
    expect(validate('')).toEqual({ code: 'CodeRequired' });
    expect(validate('F1')).toEqual({ code: 'CodeInvalid' });
    expect(validate('132')).toEqual({ code: 'CodeTaken' });
    expect(validate('33', '33')).toEqual({ alternativeCode: 'SameCode' });
    expect(validate('33', '31')).toEqual({ alternativeCode: 'CodeTaken' });
  });

  it('sends blank fields as not set', () => {
    expect(
      controlFormInput({
        code: ' 33 ',
        alternativeCode: ' ',
        name: '',
        radio: true,
      })
    ).toEqual({ code: '33', alternativeCode: null, name: null, radio: true });
  });
});

describe('CoursesSettingsTab', () => {
  const query: MockLink.MockedResponse = {
    request: { query: EVENT_COURSES, variables: { eventId: 'e1' } },
    maxUsageCount: 5,
    result: {
      data: {
        eventCourses: {
          __typename: 'EventCourses',
          controls: controls.map(row => ({
            __typename: 'EventCourseControl',
            ...row,
          })),
          courses: [{ __typename: 'EventCourse', ...courseA }],
        },
        eventClasses: [
          { __typename: 'Class', id: 1, name: 'D21' },
          { __typename: 'Class', id: 2, name: 'H21' },
        ],
      },
    },
  };
  const show = (...mocks: MockLink.MockedResponse[]) =>
    render(
      <MockedProvider mocks={[query, ...mocks]}>
        <CoursesSettingsTab eventId="e1" />
      </MockedProvider>
    );

  beforeEach(() => vi.clearAllMocks());

  it('warns about classes without a course', async () => {
    show();
    expect(
      await screen.findByText(`${K}.ClassesWithoutCourse(H21)`)
    ).toBeInTheDocument();
  });

  it('sets the alternative code and says how many results changed', async () => {
    show({
      request: {
        query: CONTROL_UPDATE,
        variables: {
          input: {
            eventId: 'e1',
            controlId: 1,
            code: '31',
            alternativeCode: '131',
            name: null,
            radio: false,
          },
        },
      },
      result: {
        data: {
          controlUpdate: {
            __typename: 'CourseEditResult',
            id: 1,
            updatedCompetitors: 3,
          },
        },
      },
    });
    fireEvent.click(
      await screen.findByRole('button', { name: `${K}.Controls.EditTitle(31)` })
    );
    const alternative = screen.getByLabelText(`${K}.Controls.AlternativeCode`);
    fireEvent.change(alternative, { target: { value: '132' } });
    fireEvent.click(screen.getByRole('button', { name: /Operations.Save/ }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      `${K}.Errors.CodeTaken`
    );
    expect(alternative).toHaveFocus();

    fireEvent.change(alternative, { target: { value: '131' } });
    fireEvent.click(screen.getByRole('button', { name: /Operations.Save/ }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: `${K}.Controls.Saved`,
          description: `${K}.Reevaluated(3)`,
        })
      )
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('marks a radio control in the table without losing its other code', async () => {
    show({
      request: {
        query: CONTROL_UPDATE,
        variables: {
          input: {
            eventId: 'e1',
            controlId: 2,
            code: '32',
            alternativeCode: '132',
            name: null,
            radio: true,
          },
        },
      },
      result: {
        data: {
          controlUpdate: {
            __typename: 'CourseEditResult',
            id: 2,
            updatedCompetitors: 0,
          },
        },
      },
    });
    fireEvent.click(
      await screen.findByRole('checkbox', {
        name: `${K}.Controls.RadioAria(32)`,
      })
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: `${K}.Controls.Saved`,
        variant: 'success',
      })
    );
  });

  it('creates a course and keeps the dialog open when saving fails', async () => {
    show({
      request: {
        query: COURSE_CREATE,
        variables: {
          input: {
            eventId: 'e1',
            name: 'B',
            length: null,
            climb: null,
            controlCodes: ['31', '45'],
            classIds: [2],
          },
        },
      },
      error: new Error('Connection lost'),
    });
    fireEvent.click(
      await screen.findByRole('button', { name: `${K}.Courses.Add` })
    );
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText(`${K}.Courses.Name`), {
      target: { value: 'B' },
    });
    fireEvent.change(dialog.getByLabelText(`${K}.Courses.Controls`), {
      target: { value: '31-45' },
    });
    expect(dialog.getByText(/Courses.NewControls\(45\)/)).toBeInTheDocument();
    expect(dialog.getByLabelText('D21 (A)')).not.toBeChecked();
    fireEvent.click(dialog.getByLabelText('H21'));
    fireEvent.click(dialog.getByRole('button', { name: /Operations.Create/ }));
    expect(await dialog.findByText('Connection lost')).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
  });

  it('does not offer to delete a course or a control in use', async () => {
    show();
    fireEvent.click(
      await screen.findByRole('button', { name: `${K}.Courses.EditTitle(A)` })
    );
    expect(screen.getByRole('button', { name: `${K}.Delete` })).toBeDisabled();
    expect(screen.getByText(`${K}.Courses.DeleteBlocked`)).toBeInTheDocument();
  });
});
