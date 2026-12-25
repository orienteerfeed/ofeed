import type { MockLink } from '@apollo/client/testing';
import { MockedProvider } from '@apollo/client/testing/react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  classFormInput,
  classFormValues,
  validateClassForm,
  type ClassRow,
} from '@/pages/Event/Settings/class-form';
import { CLASS_CREATE, ClassDialog } from '@/pages/Event/Settings/ClassDialog';
import { CLASS_UPDATE } from '@/pages/Event/Settings/classes.gql';

vi.mock('react-i18next', async () => {
  const { translate } = await import('../../Organizer/i18n-mock');
  return { useTranslation: () => ({ t: translate }) };
});
vi.mock('@/utils/toast', () => ({ toast: vi.fn() }));

const K = 'Pages.Event.Settings.Classes';
const YEAR = new Date().getFullYear();
const d21: ClassRow = {
  id: 1,
  name: 'D21',
  maxNumberOfCompetitors: 10,
  competitorsCount: 12,
  minAge: 19,
  maxAge: 34,
  minTeamMembers: null,
  maxTeamMembers: null,
  sex: 'F',
  resultListMode: null,
  fee: 150.5,
  lateEntryFeeDisabled: true,
  awardedPlaces: null,
  startMode: 'StartList',
  startName: 'Start A',
  startWindowFrom: null,
  startWindowTo: null,
};
const h21: ClassRow = { ...d21, id: 2, name: 'H21' };
const context = {
  year: 2026,
  isRelay: false,
  competitorsCount: null,
  savedLimit: null,
  otherNames: ['H21'],
};
const empty = classFormValues(null, 2026);

describe('class form', () => {
  it('round-trips a stored class through birth years', () => {
    const values = classFormValues(d21, 2026);
    expect(values).toMatchObject({
      birthYearFrom: '1992',
      birthYearTo: '2007',
      fee: '150.5',
      awardedPlaces: '',
    });
    expect(classFormInput(values, context)).toEqual({
      name: 'D21',
      maxNumberOfCompetitors: 10,
      minAge: 19,
      maxAge: 34,
      sex: 'F',
      resultListMode: 'Default',
      fee: 150.5,
      lateEntryFeeDisabled: true,
      startMode: 'StartList',
      startName: 'Start A',
      awardedPlaces: null,
    });
  });

  it('names every invalid field', () => {
    expect(validateClassForm(empty, context)).toEqual({ name: 'NameRequired' });
    expect(
      validateClassForm(
        {
          ...empty,
          name: ' h21 ',
          maxCompetitors: '-1',
          birthYearFrom: '99',
          birthYearTo: '2027',
          fee: '1,234',
          awardedPlaces: '0',
        },
        context
      )
    ).toEqual({
      name: 'NameTaken',
      maxCompetitors: 'WholeNumber',
      birthYearFrom: 'BirthYear',
      birthYearTo: 'BirthYear',
      fee: 'Fee',
      awardedPlaces: 'PositiveNumber',
    });
    expect(
      validateClassForm(
        {
          ...empty,
          name: 'D16',
          birthYearFrom: '2010',
          birthYearTo: '2009',
          minTeamMembers: '4',
          maxTeamMembers: '3',
        },
        { ...context, isRelay: true }
      )
    ).toEqual({ birthYearTo: 'BirthYearRange', maxTeamMembers: 'TeamRange' });
  });

  it('refuses a new limit below the entries but keeps a saved one', () => {
    const values = { ...empty, name: 'D21', maxCompetitors: '10' };
    const full = { ...context, competitorsCount: 12 };
    expect(validateClassForm(values, full)).toEqual({
      maxCompetitors: 'BelowCount',
    });
    expect(validateClassForm(values, { ...full, savedLimit: 10 })).toEqual({});
  });
});

function show(row: ClassRow | null, mocks: MockLink.MockedResponse[] = []) {
  const handlers = {
    onClose: vi.fn(),
    onSaved: vi.fn(async () => undefined),
    onDelete: vi.fn(),
  };
  render(
    <MockedProvider mocks={mocks}>
      <ClassDialog
        eventId="event-1"
        isRelay={false}
        row={row}
        classes={[d21, h21]}
        options={{ sex: [], resultListMode: [], startMode: [] }}
        {...handlers}
      />
    </MockedProvider>
  );
  return handlers;
}
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(`${K}.Columns.${label}`), {
    target: { value },
  });

describe('ClassDialog', () => {
  it('creates a class and closes', async () => {
    const created = vi.fn(() => ({
      data: { classCreate: { __typename: 'Class', id: 3 } },
    }));
    const handlers = show(null, [
      {
        request: {
          query: CLASS_CREATE,
          variables: {
            input: {
              eventId: 'event-1',
              name: 'D16',
              maxNumberOfCompetitors: null,
              minAge: null,
              maxAge: 16,
              sex: 'B',
              resultListMode: 'Default',
              fee: 19.99,
              lateEntryFeeDisabled: false,
              startMode: null,
              startName: null,
              awardedPlaces: 3,
            },
          },
        },
        result: created,
      },
    ]);
    type('Name', ' D16 ');
    type('BirthYearFrom', String(YEAR - 16));
    type('Fee', '19,99');
    fireEvent.click(screen.getByRole('button', { name: /Operations\.Create/ }));
    await waitFor(() => expect(handlers.onClose).toHaveBeenCalledOnce());
    expect(created).toHaveBeenCalledOnce();
    expect(handlers.onSaved).toHaveBeenCalledOnce();
  });

  it('marks and focuses the invalid field without sending anything', () => {
    const handlers = show(null);
    type('Name', 'h21');
    fireEvent.click(screen.getByRole('button', { name: /Operations\.Create/ }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      `${K}.Dialog.Errors.NameTaken`
    );
    expect(screen.getByLabelText(`${K}.Columns.Name`)).toHaveFocus();
    expect(handlers.onSaved).not.toHaveBeenCalled();
  });

  it('keeps the dialog open with the reason of a refused change', async () => {
    const handlers = show(d21, [
      {
        request: { query: CLASS_UPDATE, variables: () => true },
        error: new Error('The event already has a class with this name.'),
      } as MockLink.MockedResponse,
    ]);
    type('Name', 'D21E');
    fireEvent.click(screen.getByRole('button', { name: /Operations\.Save/ }));
    expect(
      await screen.findByText('The event already has a class with this name.')
    ).toBeInTheDocument();
    expect(handlers.onClose).not.toHaveBeenCalled();
  });

  it('hands the deletion over to its confirmation', () => {
    const handlers = show(d21);
    fireEvent.click(screen.getByRole('button', { name: `${K}.Delete.Action` }));
    expect(handlers.onDelete).toHaveBeenCalledWith(d21);
  });
});
