import { fireEvent, render, screen, within } from '@testing-library/react';
import type { TFunction } from 'i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type RequestOptions = {
  method: string;
  onSuccess: () => void;
  onError: (error: string) => void;
};

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  toast: vi.fn(),
  request: vi.fn(),
  isLoading: false,
}));

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mocks.navigate,
}));
vi.mock('@/utils', () => ({ toast: mocks.toast }));
vi.mock('@/hooks/useRequest', () => ({
  useRequest: () => ({
    request: mocks.request,
    isLoading: mocks.isLoading,
    data: null,
    error: null,
  }),
}));

import { DangerZoneCard } from '@/pages/Event/Settings/DangerZoneCard';

const t = ((key: string) => key) as unknown as TFunction;

function confirmDialog() {
  const dialog = screen.getByRole('alertdialog');
  return within(dialog);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isLoading = false;
});

describe('DangerZoneCard', () => {
  it('lists the destructive actions with their titles and buttons', () => {
    render(<DangerZoneCard t={t} eventId="race" />);

    expect(
      screen.getByText('Pages.Event.DangerZone.Title')
    ).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    for (const action of [
      'DeleteCompetitors',
      'DeleteAllEventData',
      'DeleteEvent',
    ]) {
      expect(
        screen.getByText(`Pages.Event.DangerZone.${action}.Title`)
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', {
          name: `Pages.Event.DangerZone.${action}.Button`,
        })
      ).toBeEnabled();
    }
  });

  it('deletes competitors after confirmation and reports success', () => {
    mocks.request.mockImplementation((_url: string, options: RequestOptions) =>
      options.onSuccess()
    );
    render(<DangerZoneCard t={t} eventId="race" />);

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.DangerZone.DeleteCompetitors.Button',
      })
    );
    fireEvent.click(
      confirmDialog().getByRole('button', {
        name: 'Pages.Event.DangerZone.DeleteCompetitors.ConfirmButton',
      })
    );

    expect(mocks.request).toHaveBeenCalledWith(
      expect.stringContaining('race'),
      expect.objectContaining({ method: 'DELETE' })
    );
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'default' })
    );
  });

  it('reports a failure when deleting competitors fails', () => {
    mocks.request.mockImplementation((_url: string, options: RequestOptions) =>
      options.onError('boom')
    );
    render(<DangerZoneCard t={t} eventId="race" />);

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.DangerZone.DeleteCompetitors.Button',
      })
    );
    fireEvent.click(
      confirmDialog().getByRole('button', {
        name: 'Pages.Event.DangerZone.DeleteCompetitors.ConfirmButton',
      })
    );

    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'error', description: 'boom' })
    );
  });

  it('deletes all event data and notifies the parent', () => {
    const onEventDataDeleted = vi.fn();
    mocks.request.mockImplementation((_url: string, options: RequestOptions) =>
      options.onSuccess()
    );
    render(
      <DangerZoneCard
        t={t}
        eventId="race"
        onEventDataDeleted={onEventDataDeleted}
      />
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.DangerZone.DeleteAllEventData.Button',
      })
    );
    fireEvent.click(
      confirmDialog().getByRole('button', {
        name: 'Pages.Event.DangerZone.DeleteAllEventData.ConfirmButton',
      })
    );

    expect(onEventDataDeleted).toHaveBeenCalledTimes(1);
  });

  it('reports a failure when deleting event data fails', () => {
    mocks.request.mockImplementation((_url: string, options: RequestOptions) =>
      options.onError('nope')
    );
    render(<DangerZoneCard t={t} eventId="race" />);

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.DangerZone.DeleteAllEventData.Button',
      })
    );
    fireEvent.click(
      confirmDialog().getByRole('button', {
        name: 'Pages.Event.DangerZone.DeleteAllEventData.ConfirmButton',
      })
    );

    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'error', description: 'nope' })
    );
  });

  it('deletes the event and navigates to my events', () => {
    mocks.request.mockImplementation((_url: string, options: RequestOptions) =>
      options.onSuccess()
    );
    render(<DangerZoneCard t={t} eventId="race" />);

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.DangerZone.DeleteEvent.Button',
      })
    );
    fireEvent.click(
      confirmDialog().getByRole('button', {
        name: 'Pages.Event.DangerZone.DeleteEvent.ConfirmButton',
      })
    );

    expect(mocks.navigate).toHaveBeenCalledWith({ to: '/my-events' });
  });

  it('keeps the user on the page when deleting the event fails', () => {
    mocks.request.mockImplementation((_url: string, options: RequestOptions) =>
      options.onError('denied')
    );
    render(<DangerZoneCard t={t} eventId="race" />);

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.DangerZone.DeleteEvent.Button',
      })
    );
    fireEvent.click(
      confirmDialog().getByRole('button', {
        name: 'Pages.Event.DangerZone.DeleteEvent.ConfirmButton',
      })
    );

    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'error' })
    );
  });

  it('disables actions and shows progress while a request runs', () => {
    mocks.isLoading = true;
    render(<DangerZoneCard t={t} eventId="race" />);

    const busy = screen.getAllByRole('button', {
      name: 'Operations.Deleting',
    });
    expect(busy).toHaveLength(3);
    busy.forEach(button => expect(button).toBeDisabled());
  });
});
