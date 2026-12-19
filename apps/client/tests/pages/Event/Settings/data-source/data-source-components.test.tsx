import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../../utils/account-i18n';
import { renderWithRouter } from '../../../../utils/router';

const state = vi.hoisted(() => ({ toast: vi.fn(), mutate: vi.fn() }));

vi.mock('@/utils/toast', () => ({ toast: state.toast }));
vi.mock('@apollo/client/react', () => ({
  useMutation: () => [state.mutate, { loading: false }],
}));

const { EventDataSourceInstructions } =
  await import('@/pages/Event/Settings/data-source/EventDataSourceInstructions');
const { ExternallyManagedNotice } =
  await import('@/pages/Event/Settings/data-source/ExternallyManagedNotice');

const writeText = vi.fn().mockResolvedValue(undefined);
const now = new Date('2026-12-19T10:00:00Z');

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
});

const base = {
  eventId: 'evt-1',
  meosBindings: [] as { id: number }[],
  onChanged: vi.fn(),
  now,
};

describe('EventDataSourceInstructions', () => {
  it('shows QuickEvent credentials to the owner, masked until revealed', async () => {
    await renderWithRouter(
      <EventDataSourceInstructions
        {...base}
        source="QUICKEVENT"
        canSeePassword
        password="s3cret"
        passwordExpiresAt="2026-12-25T10:00:00Z"
      />
    );
    const password = screen.getByLabelText('Event Password');
    expect(password).toHaveAttribute('type', 'password');
    fireEvent.click(screen.getByRole('button', { name: /show password/i }));
    expect(password).toHaveAttribute('type', 'text');

    fireEvent.click(screen.getByRole('button', { name: 'Copy Event id' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('evt-1'));
    fireEvent.click(screen.getByRole('button', { name: 'Copy credentials' }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        expect.stringContaining('app=quickevent')
      )
    );
  });

  it('tells other staff to ask the owner and never renders a password', async () => {
    await renderWithRouter(
      <EventDataSourceInstructions
        {...base}
        source="QUICKEVENT"
        canSeePassword={false}
        password={null}
        passwordExpiresAt={null}
      />
    );
    expect(
      screen.getByText(/Only the event owner can see the event password/)
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Event Password')).toBeNull();
  });

  it('asks the owner to set a missing or expired password', async () => {
    await renderWithRouter(
      <EventDataSourceInstructions
        {...base}
        source="MEOS"
        canSeePassword
        password="old"
        passwordExpiresAt="2026-12-18T10:00:00Z"
        passwordForm={<p>password form</p>}
      />
    );
    expect(screen.getByText('Set the event password')).toBeInTheDocument();
    expect(screen.getByText('password form')).toBeInTheDocument();
  });

  it('warns before the password expires', async () => {
    await renderWithRouter(
      <EventDataSourceInstructions
        {...base}
        source="IOF_XML"
        canSeePassword
        password="s3cret"
        passwordExpiresAt="2026-12-20T09:00:00Z"
      />
    );
    expect(
      screen.getByText('The event password expires soon')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Upload files manually' })
    ).toBeInTheDocument();
  });

  it('creates the MeOS competition id for the owner', async () => {
    await renderWithRouter(
      <EventDataSourceInstructions
        {...base}
        source="MEOS"
        canSeePassword
        password="s3cret"
        passwordExpiresAt="2026-12-25T10:00:00Z"
      />
    );
    expect(
      (screen.getByLabelText('MOP URL') as HTMLInputElement).value
    ).toMatch(/\/rest\/v1\/meos\/mop$/);
    fireEvent.click(screen.getByRole('button', { name: 'Generate binding' }));
    expect(state.mutate).toHaveBeenCalledWith({
      variables: { eventId: 'evt-1' },
    });
  });

  it('renders nothing without a source', async () => {
    await renderWithRouter(
      <div data-testid="host">
        <EventDataSourceInstructions
          {...base}
          source={null}
          canSeePassword
          password="x"
          passwordExpiresAt={null}
        />
      </div>
    );
    expect(screen.getByTestId('host')).toBeEmptyDOMElement();
  });
});

describe('ExternallyManagedNotice', () => {
  it('explains refused uploads for QuickEvent but not for IOF XML', async () => {
    const { rerender } = await renderWithRouter(
      <ExternallyManagedNotice source="QUICKEVENT" subject="uploads" />
    );
    expect(
      screen.getByText('This event is managed in QuickEvent')
    ).toBeInTheDocument();
    rerender(<ExternallyManagedNotice source="IOF_XML" subject="uploads" />);
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('explains read-only classes for external sources only', async () => {
    const { rerender } = await renderWithRouter(
      <ExternallyManagedNotice source="MEOS" subject="classes" />
    );
    expect(screen.getByRole('note')).toHaveTextContent(
      /Classes come from MeOS/
    );
    rerender(<ExternallyManagedNotice source="OFEED" subject="classes" />);
    expect(screen.queryByRole('note')).toBeNull();
  });
});
