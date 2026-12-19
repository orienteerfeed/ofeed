import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../../utils/account-i18n';

import type { EventCreateDraft } from '@/pages/Event/Settings/event-form.submit';

type RequestOptions = {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  onSuccess?: (data: unknown) => void;
  onError?: (message: string) => void;
};

const state = vi.hoisted(() => ({
  navigate: vi.fn(),
  toast: vi.fn(),
  request: vi.fn(),
  draft: null as EventCreateDraft | null,
}));

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => state.navigate,
}));
vi.mock('@/utils/toast', () => ({ toast: state.toast }));
vi.mock('@/hooks/useRequest', () => ({
  useRequest: () => ({ request: state.request }),
}));
vi.mock('@/pages/Event/Settings/EventForm', () => ({
  EventForm: ({
    onContinue,
    renderSubmitButton,
  }: {
    onContinue: (draft: EventCreateDraft) => void;
    renderSubmitButton: (s: {
      isSubmitting: boolean;
      canSubmit: boolean;
    }) => ReactNode;
  }) => (
    <form
      onSubmit={event => {
        event.preventDefault();
        if (state.draft) onContinue(state.draft);
      }}
    >
      {renderSubmitButton({ isSubmitting: false, canSubmit: true })}
    </form>
  ),
}));

const { CreateEventWizard } =
  await import('@/pages/MyEvents/CreateEventWizard');

function draft(overrides: Partial<EventCreateDraft['payload']> = {}) {
  return {
    values: {} as EventCreateDraft['values'],
    payload: {
      name: 'Sprint',
      externalSource: null,
      externalEventId: null,
      ...overrides,
    } as EventCreateDraft['payload'],
    imageFile: null,
  } satisfies EventCreateDraft;
}

function renderWizard() {
  const onCancel = vi.fn();
  const onCreated = vi.fn();
  render(
    <CreateEventWizard t={i18n.t} onCancel={onCancel} onCreated={onCreated} />
  );
  return { onCancel, onCreated };
}

function goToSourceStep() {
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
}

beforeEach(() => {
  vi.clearAllMocks();
  state.draft = draft();
  state.request.mockImplementation(
    async (url: string, options: RequestOptions) => {
      if (url.includes('image')) options.onSuccess?.({});
      else options.onSuccess?.({ data: { id: 'evt-1' } });
    }
  );
});

describe('CreateEventWizard', () => {
  it('moves to the data source step and marks it as current', () => {
    renderWizard();
    const steps = screen.getByRole('list', { name: 'Event creation steps' });
    expect(steps.querySelector('[aria-current="step"]')).toHaveTextContent(
      'General information'
    );
    goToSourceStep();
    expect(steps.querySelector('[aria-current="step"]')).toHaveTextContent(
      'Data source'
    );
    expect(
      screen.getByRole('heading', {
        name: 'Where will the competition data be managed?',
      })
    ).toHaveFocus();
  });

  it('requires an explicit choice and explains the chosen source', () => {
    renderWizard();
    goToSourceStep();
    const create = screen.getByRole('button', { name: 'Create event' });
    expect(create).toBeDisabled();
    for (const radio of screen.getAllByRole('radio'))
      expect(radio).not.toBeChecked();

    fireEvent.click(screen.getByRole('radio', { name: /QuickEvent/ }));
    expect(create).toBeEnabled();
    expect(
      screen.getByRole('heading', {
        name: 'What does this mean for your event?',
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'The event is managed in QuickEvent; OFeed presents its data.'
      )
    ).toBeInTheDocument();
  });

  it('disables ORIS without a linked ORIS event', () => {
    renderWizard();
    goToSourceStep();
    expect(screen.getByRole('radio', { name: /^ORIS/ })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Back to link an ORIS event' })
    ).toBeInTheDocument();
  });

  it('allows ORIS when step 1 linked an ORIS event, without preselecting it', () => {
    state.draft = draft({ externalSource: 'ORIS', externalEventId: '9000' });
    renderWizard();
    goToSourceStep();
    const oris = screen.getByRole('radio', { name: /^ORIS/ });
    expect(oris).toBeEnabled();
    expect(oris).not.toBeChecked();
  });

  it('creates the event with its source and an idempotency key, then opens it', async () => {
    const { onCreated } = renderWizard();
    goToSourceStep();
    fireEvent.click(screen.getByRole('radio', { name: /MeOS/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('evt-1'));
    expect(state.request).toHaveBeenCalledTimes(1);
    const [, options] = state.request.mock.calls[0] as [string, RequestOptions];
    expect(options.method).toBe('POST');
    expect(options.headers?.['Idempotency-Key']).toMatch(/.{8,}/);
    expect(JSON.parse(options.body as string)).toMatchObject({
      name: 'Sprint',
      dataSource: 'MEOS',
    });
    expect(state.navigate).toHaveBeenCalledWith({
      to: '/events/$eventId/manage',
      params: { eventId: 'evt-1' },
      search: { created: true },
    });
  });

  it('reuses the idempotency key when the create is retried', async () => {
    state.request.mockImplementationOnce(
      async (_url: string, options: RequestOptions) => {
        options.onError?.('Network error');
      }
    );
    renderWizard();
    goToSourceStep();
    fireEvent.click(screen.getByRole('radio', { name: /^OFeed/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
    expect(await screen.findByText('Network error')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
    await waitFor(() => expect(state.navigate).toHaveBeenCalled());
    const keys = state.request.mock.calls.map(
      call => (call[1] as RequestOptions).headers?.['Idempotency-Key']
    );
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('sends one request on a double click', async () => {
    let finish: () => void = () => {};
    state.request.mockImplementation(
      (_url: string, options: RequestOptions) =>
        new Promise<void>(resolve => {
          finish = () => {
            options.onSuccess?.({ data: { id: 'evt-1' } });
            resolve();
          };
        })
    );
    renderWizard();
    goToSourceStep();
    fireEvent.click(screen.getByRole('radio', { name: /^OFeed/ }));
    const create = screen.getByRole('button', { name: 'Create event' });
    fireEvent.click(create);
    fireEvent.click(create);
    finish();
    await waitFor(() => expect(state.navigate).toHaveBeenCalled());
    expect(state.request).toHaveBeenCalledTimes(1);
  });

  it('keeps the event when the image upload fails', async () => {
    state.draft = {
      ...draft(),
      imageFile: new File(['x'], 'cover.png', { type: 'image/png' }),
    };
    state.request.mockImplementation(
      async (url: string, options: RequestOptions) => {
        if (options.body instanceof FormData) return; // upload failed
        options.onSuccess?.({ data: { id: 'evt-1' } });
        void url;
      }
    );
    renderWizard();
    goToSourceStep();
    fireEvent.click(screen.getByRole('radio', { name: /^OFeed/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
    await waitFor(() => expect(state.navigate).toHaveBeenCalled());
    expect(state.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Event created without the image',
        variant: 'warning',
      })
    );
    expect(
      state.request.mock.calls.filter(
        call => !((call[1] as RequestOptions).body instanceof FormData)
      )
    ).toHaveLength(1);
  });

  it('returns to step 1 with Back', () => {
    renderWizard();
    goToSourceStep();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(
      screen.getByRole('button', { name: 'Continue' })
    ).toBeInTheDocument();
  });
});
