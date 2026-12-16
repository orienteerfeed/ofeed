import { MockedProvider } from '@apollo/client/testing/react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ClassesSettingsTab } from '@/pages/Event/Settings/ClassesSettingsTab';
import {
  CLASS_DELETE,
  CLASS_UPDATE,
  EVENT_CLASSES,
  LOAD_CLASS_DEFINITIONS_FROM_EXTERNAL_SYSTEM,
} from '@/pages/Event/Settings/classes.gql';

const t = ((key: string) => key) as never;

const baseClass = {
  id: 1,
  name: 'H21',
  maxNumberOfCompetitors: 20,
  competitorsCount: 15,
  minAge: 21,
  maxAge: null,
  minTeamMembers: null,
  maxTeamMembers: null,
  sex: 'M',
  resultListMode: null,
  fee: 100,
  lateEntryFeeDisabled: false,
  awardedPlaces: 3,
  startMode: null,
  startName: null,
  startWindowFrom: null,
  startWindowTo: null,
  __typename: 'Class',
};

const classesMock = {
  request: { query: EVENT_CLASSES, variables: { eventId: 'event-1' } },
  result: { data: { eventClasses: [baseClass] } },
};

describe('ClassesSettingsTab', () => {
  it('renders the class name read-only and field inputs', async () => {
    render(
      <MockedProvider mocks={[classesMock]}>
        <ClassesSettingsTab
          t={t}
          eventId="event-1"
          isRelay={false}
          timezone="Europe/Prague"
        />
      </MockedProvider>
    );

    expect(await screen.findByText('H21')).toBeInTheDocument();
    expect(screen.getByLabelText('H21 competitorsCount')).toHaveTextContent(
      '15'
    );
    expect(screen.getByLabelText('H21 maxNumberOfCompetitors')).toHaveValue(20);
  });

  it('offers adding and editing only with the data source OFeed', async () => {
    const show = (dataSource: 'OFEED' | 'ORIS' | null) =>
      render(
        <MockedProvider mocks={[classesMock]}>
          <ClassesSettingsTab
            t={t}
            eventId="event-1"
            isRelay={false}
            timezone="Europe/Prague"
            dataSource={dataSource}
          />
        </MockedProvider>
      );
    const add = 'Pages.Event.Settings.Classes.Dialog.Add';
    const hint = 'Pages.Event.Settings.Classes.SourceHint';

    const oris = show('ORIS');
    await screen.findByText('H21');
    expect(screen.queryByRole('button', { name: add })).not.toBeInTheDocument();
    expect(screen.queryByText(hint)).not.toBeInTheDocument();
    oris.unmount();

    const unset = show(null);
    expect(await screen.findByText(hint)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: add })).not.toBeInTheDocument();
    unset.unmount();

    show('OFEED');
    fireEvent.click(await screen.findByRole('button', { name: add }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('does not render team-size columns when not relay', async () => {
    render(
      <MockedProvider mocks={[classesMock]}>
        <ClassesSettingsTab
          t={t}
          eventId="event-1"
          isRelay={false}
          timezone="Europe/Prague"
        />
      </MockedProvider>
    );

    await screen.findByText('H21');
    expect(
      screen.queryByLabelText('H21 minTeamMembers')
    ).not.toBeInTheDocument();
  });

  it('keeps the new value when the classUpdate mutation succeeds', async () => {
    const updateMock = {
      request: {
        query: CLASS_UPDATE,
        variables: { input: { classId: 1, maxNumberOfCompetitors: 25 } },
      },
      result: {
        data: {
          classUpdate: {
            message: 'Class updated',
            __typename: 'ResponseMessage',
          },
        },
      },
    };

    render(
      <MockedProvider mocks={[classesMock, updateMock]}>
        <ClassesSettingsTab
          t={t}
          eventId="event-1"
          isRelay={false}
          timezone="Europe/Prague"
        />
      </MockedProvider>
    );

    const input = await screen.findByLabelText('H21 maxNumberOfCompetitors');
    fireEvent.change(input, { target: { value: '25' } });
    fireEvent.blur(input);

    // Value persists (no revert) only if the mutation matched the expected
    // variables and resolved successfully.
    await waitFor(() => expect(input).toHaveValue(25));
  });

  it('saves the trimmed start name of a class on blur', async () => {
    const updateMock = {
      request: {
        query: CLASS_UPDATE,
        variables: { input: { classId: 1, startName: 'Start B' } },
      },
      result: {
        data: {
          classUpdate: {
            message: 'Class updated',
            __typename: 'ResponseMessage',
          },
        },
      },
    };

    render(
      <MockedProvider mocks={[classesMock, updateMock]}>
        <ClassesSettingsTab
          t={t}
          eventId="event-1"
          isRelay={false}
          timezone="Europe/Prague"
        />
      </MockedProvider>
    );

    const input = await screen.findByLabelText(
      'Pages.Event.Settings.Classes.StartNameAria'
    );
    fireEvent.change(input, { target: { value: '  Start B ' } });
    fireEvent.blur(input);

    await waitFor(() => expect(input).toHaveValue('Start B'));
  });

  it('allows zero maxNumberOfCompetitors to close a class', async () => {
    const updateMock = {
      request: {
        query: CLASS_UPDATE,
        variables: { input: { classId: 1, maxNumberOfCompetitors: 0 } },
      },
      result: {
        data: {
          classUpdate: {
            message: 'Class updated',
            __typename: 'ResponseMessage',
          },
        },
      },
    };

    render(
      <MockedProvider mocks={[classesMock, updateMock]}>
        <ClassesSettingsTab
          t={t}
          eventId="event-1"
          isRelay={false}
          timezone="Europe/Prague"
        />
      </MockedProvider>
    );

    const input = await screen.findByLabelText('H21 maxNumberOfCompetitors');
    fireEvent.change(input, { target: { value: '0' } });
    fireEvent.blur(input);

    await waitFor(() => expect(input).toHaveValue(0));
  });

  it('marks maxNumberOfCompetitors invalid when competitorsCount exceeds it', async () => {
    const overCapacityClass = {
      ...baseClass,
      maxNumberOfCompetitors: 10,
      competitorsCount: 15,
    };
    const mock = {
      request: { query: EVENT_CLASSES, variables: { eventId: 'event-1' } },
      result: { data: { eventClasses: [overCapacityClass] } },
    };

    render(
      <MockedProvider mocks={[mock]}>
        <ClassesSettingsTab
          t={t}
          eventId="event-1"
          isRelay={false}
          timezone="Europe/Prague"
        />
      </MockedProvider>
    );

    const input = await screen.findByLabelText('H21 maxNumberOfCompetitors');
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });

  it('reverts and shows error when maxNumberOfCompetitors is set below current competitor count', async () => {
    render(
      <MockedProvider mocks={[classesMock]}>
        <ClassesSettingsTab
          t={t}
          eventId="event-1"
          isRelay={false}
          timezone="Europe/Prague"
        />
      </MockedProvider>
    );

    const input = await screen.findByLabelText('H21 maxNumberOfCompetitors');
    // baseClass.competitorsCount = 15; setting max to 10 should fail
    fireEvent.change(input, { target: { value: '10' } });
    fireEvent.blur(input);

    // reverts to the original value (20)
    await waitFor(() =>
      expect(screen.getByLabelText('H21 maxNumberOfCompetitors')).toHaveValue(
        20
      )
    );
  });

  it('displays age bounds as birth years and stores edits back as age', async () => {
    const refYear = new Date().getFullYear();
    // baseClass.minAge = 21 -> "birth year to" shows refYear - 21
    // editing "birth year from" to 2000 -> maxAge = refYear - 2000 (>= minAge=21, so valid)
    const newFromYear = 2000;
    const editMock = {
      request: {
        query: CLASS_UPDATE,
        variables: {
          input: { classId: 1, minAge: 21, maxAge: refYear - newFromYear },
        },
      },
      result: {
        data: {
          classUpdate: {
            message: 'Class updated',
            __typename: 'ResponseMessage',
          },
        },
      },
    };

    render(
      <MockedProvider mocks={[classesMock, editMock]}>
        <ClassesSettingsTab
          t={t}
          eventId="event-1"
          isRelay={false}
          timezone="Europe/Prague"
        />
      </MockedProvider>
    );

    const to = await screen.findByLabelText('H21 birthYearTo');
    expect(to).toHaveValue(refYear - 21);

    const from = screen.getByLabelText('H21 birthYearFrom');
    fireEvent.change(from, { target: { value: String(newFromYear) } });
    fireEvent.blur(from);

    // Persists (no revert) only if the mutation matched the converted age.
    await waitFor(() => expect(from).toHaveValue(newFromYear));
  });

  it('reverts the field and shows an error when the mutation fails', async () => {
    const errorMock = {
      request: {
        query: CLASS_UPDATE,
        variables: { input: { classId: 1, maxNumberOfCompetitors: 25 } },
      },
      error: new Error('Not authorized for this event'),
    };

    render(
      <MockedProvider mocks={[classesMock, errorMock]}>
        <ClassesSettingsTab
          t={t}
          eventId="event-1"
          isRelay={false}
          timezone="Europe/Prague"
        />
      </MockedProvider>
    );

    const input = await screen.findByLabelText('H21 maxNumberOfCompetitors');
    fireEvent.change(input, { target: { value: '25' } });
    fireEvent.blur(input);

    await waitFor(() => expect(input).toHaveValue(20));
  });

  it('keeps a previous successful save when a later field save fails', async () => {
    const feeUpdateMock = {
      request: {
        query: CLASS_UPDATE,
        variables: { input: { classId: 1, fee: 125 } },
      },
      result: {
        data: {
          classUpdate: {
            message: 'Class updated',
            __typename: 'ResponseMessage',
          },
        },
      },
    };
    const capacityErrorMock = {
      request: {
        query: CLASS_UPDATE,
        variables: { input: { classId: 1, maxNumberOfCompetitors: 25 } },
      },
      error: new Error('Save failed'),
    };

    render(
      <MockedProvider mocks={[classesMock, feeUpdateMock, capacityErrorMock]}>
        <ClassesSettingsTab
          t={t}
          eventId="event-1"
          isRelay={false}
          timezone="Europe/Prague"
        />
      </MockedProvider>
    );

    const feeInput = await screen.findByLabelText('H21 fee');
    fireEvent.change(feeInput, { target: { value: '125' } });
    fireEvent.blur(feeInput);
    await waitFor(() => expect(feeInput).toHaveValue(125));

    const capacityInput = screen.getByLabelText('H21 maxNumberOfCompetitors');
    fireEvent.change(capacityInput, { target: { value: '25' } });
    fireEvent.blur(capacityInput);

    await waitFor(() => expect(capacityInput).toHaveValue(20));
    expect(feeInput).toHaveValue(125);
  });

  it('shows the external definition action only for linked events with classes', async () => {
    const { rerender } = render(
      <MockedProvider mocks={[classesMock]}>
        <ClassesSettingsTab
          t={t}
          eventId="event-1"
          isRelay={false}
          timezone="Europe/Prague"
        />
      </MockedProvider>
    );

    await screen.findByText('H21');
    expect(
      screen.queryByRole('button', {
        name: 'Pages.Event.Settings.Classes.LoadDefinitions.Action',
      })
    ).not.toBeInTheDocument();

    rerender(
      <MockedProvider mocks={[classesMock]}>
        <ClassesSettingsTab
          t={t}
          eventId="event-1"
          isRelay={false}
          timezone="Europe/Prague"
          externalSource="ORIS"
          externalEventId="8835"
        />
      </MockedProvider>
    );

    expect(
      await screen.findByRole('button', {
        name: 'Pages.Event.Settings.Classes.LoadDefinitions.Action',
      })
    ).toBeInTheDocument();
  });

  it('confirms and loads class definitions from the external system', async () => {
    const loadedClass = {
      ...baseClass,
      fee: 150,
      sex: 'B',
      lateEntryFeeDisabled: true,
    };
    const loadMock = {
      request: {
        query: LOAD_CLASS_DEFINITIONS_FROM_EXTERNAL_SYSTEM,
        variables: { eventId: 'event-1' },
      },
      result: {
        data: {
          loadClassDefinitionsFromExternalSystem: {
            message: 'Class definitions loaded',
            __typename: 'ResponseMessage',
          },
        },
      },
    };
    const refetchMock = {
      request: { query: EVENT_CLASSES, variables: { eventId: 'event-1' } },
      result: { data: { eventClasses: [loadedClass] } },
    };

    render(
      <MockedProvider mocks={[classesMock, loadMock, refetchMock]}>
        <ClassesSettingsTab
          t={t}
          eventId="event-1"
          isRelay={false}
          timezone="Europe/Prague"
          externalSource="ORIS"
          externalEventId="8835"
        />
      </MockedProvider>
    );

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Pages.Event.Settings.Classes.LoadDefinitions.Action',
      })
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Pages.Event.Settings.Classes.LoadDefinitions.ConfirmButton',
      })
    );

    await waitFor(() =>
      expect(screen.getByLabelText('H21 fee')).toHaveValue(150)
    );
  });
});

describe('class deletion', () => {
  const openClassActions = async () => {
    const trigger = await screen.findByRole('button', {
      name: 'Pages.Event.Settings.Classes.ActionsMenu',
    });
    expect(trigger).toHaveClass('h-8', 'w-8', 'p-0');
    expect(trigger).toHaveTextContent('');
    expect(trigger.closest('td')).toHaveClass('whitespace-nowrap');
    expect(trigger.parentElement).toHaveClass('flex-nowrap');
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    return screen.findByRole('menuitem', {
      name: 'Pages.Event.Settings.Classes.Delete.Action',
    });
  };

  const renderClasses = (deletionMock?: {
    request: {
      query: typeof CLASS_DELETE;
      variables: { eventId: string; classId: number };
    };
    result?: { data: { classDelete: { message: string; __typename: string } } };
    error?: Error;
  }) =>
    render(
      <MockedProvider
        mocks={[
          classesMock,
          ...(deletionMock ? [deletionMock] : []),
          {
            request: classesMock.request,
            result: { data: { eventClasses: [] } },
          },
        ]}
      >
        <ClassesSettingsTab
          t={t}
          eventId="event-1"
          isRelay={false}
          timezone="Europe/Prague"
        />
      </MockedProvider>
    );
  it('requires confirmation and cancels without deleting a populated class', async () => {
    renderClasses();
    fireEvent.click(await openClassActions());
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Event.Settings.Classes.Delete.Description')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Operations.Cancel' }));
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    );
    expect(screen.getByText('H21')).toBeInTheDocument();
  });
  it('deletes the confirmed category and removes it from the table', async () => {
    const result = vi.fn(() => ({
      data: {
        classDelete: { message: 'Deleted', __typename: 'ResponseMessage' },
      },
    }));
    render(
      <MockedProvider
        mocks={[
          classesMock,
          {
            request: {
              query: CLASS_DELETE,
              variables: { eventId: 'event-1', classId: 1 },
            },
            result,
          },
          {
            request: classesMock.request,
            result: { data: { eventClasses: [] } },
          },
        ]}
      >
        <ClassesSettingsTab
          t={t}
          eventId="event-1"
          isRelay={false}
          timezone="Europe/Prague"
        />
      </MockedProvider>
    );
    fireEvent.click(await openClassActions());
    expect(result).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Settings.Classes.Delete.Confirm',
      })
    );
    await waitFor(() => expect(result).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(screen.queryByText('H21')).not.toBeInTheDocument()
    );
  });
  it('keeps the class visible when the server rejects deletion', async () => {
    renderClasses({
      request: {
        query: CLASS_DELETE,
        variables: { eventId: 'event-1', classId: 1 },
      },
      error: new Error('Not authorised'),
    });
    fireEvent.click(await openClassActions());
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Settings.Classes.Delete.Confirm',
      })
    );
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    );
    expect(screen.getByText('H21')).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getByRole('button', {
          name: 'Pages.Event.Settings.Classes.ActionsMenu',
        })
      ).toBeEnabled()
    );
  });

  it('flags and reverts invalid or inverted birth-year bounds', async () => {
    const refYear = new Date().getFullYear();
    const boundedClass = { ...baseClass, minAge: 21, maxAge: 40 };
    render(
      <MockedProvider
        mocks={[
          {
            request: {
              query: EVENT_CLASSES,
              variables: { eventId: 'event-1' },
            },
            result: { data: { eventClasses: [boundedClass] } },
          },
        ]}
      >
        <ClassesSettingsTab
          t={t}
          eventId="event-1"
          isRelay={false}
          timezone="Europe/Prague"
        />
      </MockedProvider>
    );

    const from = await screen.findByLabelText('H21 birthYearFrom');
    const to = screen.getByLabelText('H21 birthYearTo');
    expect(from).toHaveValue(refYear - 40);
    expect(to).toHaveValue(refYear - 21);

    // Too short a year is invalid and reverted.
    fireEvent.change(from, { target: { value: '99' } });
    expect(from).toHaveAttribute('aria-invalid', 'true');
    fireEvent.blur(from);
    await waitFor(() => expect(from).toHaveValue(refYear - 40));

    // "From" later than "to" is inverted and reverted.
    fireEvent.change(from, { target: { value: String(refYear - 5) } });
    expect(from).toHaveAttribute('aria-invalid', 'true');
    fireEvent.blur(from);
    await waitFor(() => expect(from).toHaveValue(refYear - 40));
    expect(from).not.toHaveAttribute('aria-invalid');

    fireEvent.change(to, { target: { value: '12' } });
    fireEvent.blur(to);
    await waitFor(() => expect(to).toHaveValue(refYear - 21));

    fireEvent.change(to, { target: { value: String(refYear - 60) } });
    expect(to).toHaveAttribute('aria-invalid', 'true');
    fireEvent.blur(to);
    await waitFor(() => expect(to).toHaveValue(refYear - 21));
  });
});
