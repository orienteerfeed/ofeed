import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../utils/account-i18n';
import { renderWithRouter } from '../../utils/router';

const mocks = vi.hoisted(() => ({
  submit: vi.fn(),
  capture: vi.fn(),
  imageToCanvas: vi.fn(),
  supported: true,
  turnstile: {
    status: 'verified' as string,
    token: 'tok' as string | null,
    reset: vi.fn(),
    containerRef: vi.fn(),
  },
  user: null as null | { email: string },
  feedbackEmail: '',
  exportFile: vi.fn(),
}));

vi.mock('@/config', () => {
  const config = {
    BASE_API_URL: 'http://api.test',
    TURNSTILE_SITE_KEY: 'key',
    get FEEDBACK_EMAIL() {
      return mocks.feedbackEmail;
    },
    GITHUB_REPO_URL: 'https://github.com/x/y',
  };
  return { config, default: config };
});
vi.mock('@/lib/feedback/api', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/feedback/api')>()),
  submitFeedback: mocks.submit,
}));
vi.mock('@/lib/feedback/screenshot', () => ({
  captureScreen: mocks.capture,
  imageFileToCanvas: mocks.imageToCanvas,
  isScreenCaptureSupported: () => mocks.supported,
}));
vi.mock('@/hooks/useTurnstile', () => ({
  useTurnstile: () => mocks.turnstile,
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock('next-themes', () => ({ useTheme: () => ({ theme: 'dark' }) }));
vi.mock('@/components/organisms/ScreenshotEditor', () => ({
  ScreenshotEditor: ({
    ref,
    onRemove,
  }: {
    ref?: React.Ref<{ exportFile: () => Promise<File | null> }>;
    onRemove: () => void;
  }) => {
    if (typeof ref === 'function') ref({ exportFile: mocks.exportFile });
    else if (ref) {
      (ref as React.RefObject<unknown>).current = {
        exportFile: mocks.exportFile,
      };
    }
    return (
      <div data-testid="editor">
        <button type="button" onClick={onRemove}>
          remove-shot
        </button>
      </div>
    );
  },
}));

const { FeedbackForm } = await import('@/components/organisms/FeedbackForm');
const { FeedbackSubmitError } = await import('@/lib/feedback/api');

const TITLE = 'Results do not update';
const MESSAGE = 'After switching category the table stayed the same.';

function renderForm(
  props: Partial<React.ComponentProps<typeof FeedbackForm>> = {}
) {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  return renderWithRouter(
    <QueryClientProvider client={client}>
      <FeedbackForm variant="page" route="events" {...props} />
    </QueryClientProvider>,
    { initialPath: '/about' }
  );
}

async function fillValid() {
  fireEvent.change(screen.getByLabelText('Short title'), {
    target: { value: TITLE },
  });
  fireEvent.change(
    screen.getByLabelText('What happened and how to reproduce it'),
    { target: { value: MESSAGE } }
  );
  fireEvent.change(screen.getByLabelText('E-mail for the reply'), {
    target: { value: 'jan@example.cz' },
  });
  fireEvent.click(
    screen.getByRole('checkbox', { name: /I agree to my report/ })
  );
}

const send = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Send report' }));

const chooseFiles = (files: File[]) =>
  fireEvent.change(screen.getByTestId('attachment-input'), {
    target: { files },
  });

const png = (name = 'a.png', size = 10) =>
  new File([new Uint8Array(size)], name, { type: 'image/png' });

beforeEach(() => {
  mocks.submit.mockReset().mockResolvedValue(undefined);
  mocks.capture.mockReset();
  mocks.imageToCanvas.mockReset();
  mocks.exportFile.mockReset();
  mocks.supported = true;
  mocks.turnstile.status = 'verified';
  mocks.turnstile.token = 'tok';
  mocks.turnstile.reset.mockReset();
  mocks.user = null;
  mocks.feedbackEmail = '';
});
afterEach(() => vi.restoreAllMocks());

describe('validation', () => {
  it('shows field errors for an empty form and sends nothing', async () => {
    await renderForm();
    send();
    expect(await screen.findAllByText('This field is required.')).toHaveLength(
      3
    );
    expect(
      screen.getByText('Without consent the report cannot be sent.')
    ).toBeVisible();
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it('validates length and e-mail format while typing', async () => {
    await renderForm();
    fireEvent.change(screen.getByLabelText('Short title'), {
      target: { value: 'ab' },
    });
    expect(
      await screen.findByText('Enter at least 3 characters.')
    ).toBeVisible();
    fireEvent.change(screen.getByLabelText('E-mail for the reply'), {
      target: { value: 'nope' },
    });
    expect(
      await screen.findByText('Enter a valid e-mail address.')
    ).toBeVisible();
    fireEvent.change(screen.getByLabelText('Short title'), {
      target: { value: 'x'.repeat(121) },
    });
    expect(
      await screen.findByText('Use at most 120 characters.')
    ).toBeVisible();
  });

  it('prefills the e-mail for a signed-in user', async () => {
    mocks.user = { email: 'me@example.cz' };
    await renderForm();
    expect(screen.getByLabelText('E-mail for the reply')).toHaveValue(
      'me@example.cz'
    );
  });

  it('switches the copy per type', async () => {
    await renderForm({ initialType: 'feature' });
    expect(
      screen.getByLabelText('What should OFeed do, and why')
    ).toBeVisible();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Contact' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Contact' }));
    expect(await screen.findByLabelText('Your message')).toBeVisible();
  });
});

describe('submit', () => {
  it('sends the validated submission, files and token', async () => {
    await renderForm();
    await fillValid();
    chooseFiles([png('a.png'), new File(['log'], 'x.log', { type: '' })]);
    send();
    await waitFor(() => expect(mocks.submit).toHaveBeenCalledOnce());
    const payload = mocks.submit.mock.calls[0]?.[0];
    expect(payload.submission).toEqual({
      type: 'bug',
      title: TITLE,
      message: MESSAGE,
      email: 'jan@example.cz',
      consent: true,
      technicalData: undefined,
    });
    expect(payload.files.map((f: File) => f.name)).toEqual(['a.png', 'x.log']);
    expect(payload.turnstileToken).toBe('tok');
  });

  it('adds opt-in technical data with a fixed screen label', async () => {
    await renderForm({ route: 'events' });
    await fillValid();
    fireEvent.click(
      screen.getByRole('checkbox', { name: /Include technical data/ })
    );
    send();
    await waitFor(() => expect(mocks.submit).toHaveBeenCalled());
    const data = mocks.submit.mock.calls[0]?.[0].submission.technicalData;
    expect(data.route).toBe('events');
    expect(data.theme).toBe('dark');
  });

  it('disables the button while pending (no double submit)', async () => {
    let resolve: () => void = () => {};
    mocks.submit.mockReturnValue(new Promise<void>(r => (resolve = r)));
    await renderForm();
    await fillValid();
    send();
    const button = await screen.findByRole('button', { name: 'Sending…' });
    expect(button).toBeDisabled();
    fireEvent.submit(screen.getByTestId('feedback-form'));
    expect(mocks.submit).toHaveBeenCalledOnce();
    await act(async () => resolve());
  });

  it('asks the visitor to wait when no token exists yet', async () => {
    mocks.turnstile.token = null;
    await renderForm();
    await fillValid();
    send();
    expect(
      await screen.findByText(/Wait for the spam check to finish/)
    ).toBeVisible();
    expect(mocks.submit).not.toHaveBeenCalled();
  });
});

describe('sent state', () => {
  it('shows the success screen on a page and offers another report', async () => {
    await renderForm();
    await fillValid();
    send();
    expect(
      await screen.findByRole('heading', { name: 'Report sent' })
    ).toBeVisible();
    expect(screen.getByTestId('feedback-sent')).toHaveTextContent(
      'jan@example.cz'
    );
    expect(
      screen.getByRole('link', { name: 'Open the roadmap' })
    ).toHaveAttribute('href', '/roadmap');
    fireEvent.click(
      screen.getByRole('button', { name: 'Send another report' })
    );
    expect(await screen.findByLabelText('Short title')).toHaveValue('');
    expect(mocks.turnstile.reset).toHaveBeenCalled();
  });

  it('offers Close inside a dialog', async () => {
    const onClose = vi.fn();
    await renderForm({ variant: 'dialog', onClose });
    await fillValid();
    send();
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('server errors', () => {
  it.each([
    ['validation', 400, 'rejected some of the data'],
    ['turnstile', 403, 'spam check failed'],
    ['tooLarge', 413, 'attachments are too large'],
    ['unsupportedType', 415, 'unsupported type'],
    ['rateLimited', 429, 'Too many reports'],
    ['unavailable', 502, 'could not be delivered'],
    ['network', null, 'Could not reach the server'],
    ['unknown', 500, 'could not be sent'],
  ] as const)(
    'handles %s and keeps the form content',
    async (kind, status, text) => {
      mocks.submit.mockRejectedValue(new FeedbackSubmitError(kind, status));
      await renderForm();
      await fillValid();
      send();
      const error = await screen.findByTestId('feedback-error');
      expect(error).toHaveTextContent(text);
      expect(error).toHaveAttribute('data-error-kind', kind);
      // single-use token: reset after every failed attempt
      expect(mocks.turnstile.reset).toHaveBeenCalledOnce();
      expect(screen.getByLabelText('Short title')).toHaveValue(TITLE);
      const retry = within(error).queryByRole('button', { name: 'Try again' });
      if (kind === 'rateLimited') expect(retry).toBeNull();
      else expect(retry).not.toBeNull();
    }
  );

  it('retries the submission', async () => {
    mocks.submit.mockRejectedValueOnce(
      new FeedbackSubmitError('unavailable', 502)
    );
    await renderForm();
    await fillValid();
    send();
    const error = await screen.findByTestId('feedback-error');
    fireEvent.click(within(error).getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByRole('heading', { name: 'Report sent' })
    ).toBeVisible();
    expect(mocks.submit).toHaveBeenCalledTimes(2);
  });

  it('shows server field errors next to the field', async () => {
    mocks.submit.mockRejectedValue(
      new FeedbackSubmitError('validation', 400, { email: 'bad' })
    );
    await renderForm();
    await fillValid();
    send();
    expect(
      await screen.findByText('The server did not accept this value.')
    ).toBeVisible();
  });

  it('treats an unexpected exception as unknown', async () => {
    mocks.submit.mockRejectedValue(new Error('boom'));
    await renderForm();
    await fillValid();
    send();
    expect(await screen.findByTestId('feedback-error')).toHaveAttribute(
      'data-error-kind',
      'unknown'
    );
  });
});

describe('attachments', () => {
  it('lists valid files and removes them', async () => {
    await renderForm();
    chooseFiles([png('a.png')]);
    expect(await screen.findByText('a.png')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Remove a.png' }));
    expect(screen.queryByTestId('attachment-item')).toBeNull();
  });

  it('marks a bad file, blocks sending and recovers after removal', async () => {
    await renderForm();
    await fillValid();
    chooseFiles([
      png('ok.png'),
      new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' }),
    ]);
    expect(
      await screen.findByText('This file type is not allowed')
    ).toBeVisible();
    send();
    expect(
      await screen.findByText('Remove the files marked above before sending.')
    ).toBeVisible();
    expect(mocks.submit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove x.svg' }));
    send();
    await waitFor(() => expect(mocks.submit).toHaveBeenCalledOnce());
  });

  it('rejects files beyond the limit with a count error', async () => {
    await renderForm();
    chooseFiles(Array.from({ length: 6 }, (_, i) => png(`f${i}.png`)));
    expect(
      await screen.findByText('At most 5 files can be attached')
    ).toBeVisible();
  });

  it('accepts dropped files', async () => {
    await renderForm();
    const zone = screen.getByTestId('attachment-dropzone');
    fireEvent.dragOver(zone);
    expect(zone).toHaveAttribute('data-dragging', 'true');
    fireEvent.drop(zone, { dataTransfer: { files: [png('dropped.png')] } });
    expect(await screen.findByText('dropped.png')).toBeVisible();
    expect(zone).not.toHaveAttribute('data-dragging');
    fireEvent.dragOver(zone);
    fireEvent.dragLeave(zone);
    expect(zone).not.toHaveAttribute('data-dragging');
  });

  it('blocks when the files together exceed the total limit', async () => {
    await renderForm();
    await fillValid();
    const big = (name: string) =>
      new File([new Uint8Array(8 * 1024 * 1024)], name, { type: 'image/png' });
    chooseFiles([big('1.png'), big('2.png'), big('3.png')]);
    await screen.findByText('3.png');
    send();
    expect(
      await screen.findByText(/together are larger than 20 MB/)
    ).toBeVisible();
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it('counts the screenshot against the file limit', async () => {
    const canvas = document.createElement('canvas');
    mocks.capture.mockResolvedValue({ status: 'ok', canvas });
    mocks.exportFile.mockResolvedValue(png('shot.png'));
    await renderForm();
    await fillValid();
    chooseFiles(Array.from({ length: 5 }, (_, i) => png(`f${i}.png`)));
    await screen.findByText('f4.png');
    fireEvent.click(screen.getByRole('button', { name: 'Take a screenshot' }));
    await screen.findByTestId('editor');
    send();
    expect(
      await screen.findByText(
        /At most 5 files can be attached, including the screenshot/
      )
    ).toBeVisible();
  });
});

describe('screenshot', () => {
  it('captures, edits and sends the exported PNG first', async () => {
    mocks.capture.mockResolvedValue({
      status: 'ok',
      canvas: document.createElement('canvas'),
    });
    const shot = png('shot.png', 20);
    mocks.exportFile.mockResolvedValue(shot);
    await renderForm();
    await fillValid();
    chooseFiles([png('a.png')]);
    fireEvent.click(screen.getByRole('button', { name: 'Take a screenshot' }));
    expect(await screen.findByTestId('editor')).toBeVisible();
    send();
    await waitFor(() => expect(mocks.submit).toHaveBeenCalled());
    expect(mocks.submit.mock.calls[0]?.[0].files[0]).toBe(shot);
    expect(mocks.submit.mock.calls[0]?.[0].files).toHaveLength(2);
  });

  it.each(['null', 'throw'] as const)(
    'keeps the form and does not send if export returns %s',
    async mode => {
      mocks.capture.mockResolvedValue({
        status: 'ok',
        canvas: document.createElement('canvas'),
      });
      if (mode === 'null') mocks.exportFile.mockResolvedValue(null);
      else mocks.exportFile.mockRejectedValue(new Error('encoding failed'));
      await renderForm();
      await fillValid();
      fireEvent.click(
        screen.getByRole('button', { name: 'Take a screenshot' })
      );
      await screen.findByTestId('editor');
      send();
      expect(await screen.findByText(/could not be exported/)).toBeVisible();
      expect(screen.getByTestId('editor')).toBeVisible();
      expect(mocks.submit).not.toHaveBeenCalled();
      fireEvent.click(screen.getByText('remove-shot'));
      expect(screen.queryByText(/could not be exported/)).toBeNull();
      send();
      await waitFor(() => expect(mocks.submit).toHaveBeenCalledOnce());
      expect(mocks.submit.mock.calls[0]?.[0].files).toEqual([]);
    }
  );

  it('does not send a screenshot that exceeds the per-file limit', async () => {
    mocks.capture.mockResolvedValue({
      status: 'ok',
      canvas: document.createElement('canvas'),
    });
    mocks.exportFile.mockResolvedValue(png('large.png', 8 * 1024 * 1024 + 1));
    await renderForm();
    await fillValid();
    fireEvent.click(screen.getByRole('button', { name: 'Take a screenshot' }));
    await screen.findByTestId('editor');
    send();
    expect(await screen.findByText(/screenshot exceeds 8 MB/)).toBeVisible();
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it('removes the screenshot', async () => {
    mocks.capture.mockResolvedValue({
      status: 'ok',
      canvas: document.createElement('canvas'),
    });
    await renderForm();
    fireEvent.click(screen.getByRole('button', { name: 'Take a screenshot' }));
    fireEvent.click(await screen.findByText('remove-shot'));
    expect(screen.queryByTestId('editor')).toBeNull();
  });

  it.each([
    ['denied', /did not allow screen sharing/],
    ['failed', /could not be taken/],
  ] as const)(
    'falls back to the picker when capture is %s',
    async (status, text) => {
      mocks.capture.mockResolvedValue({ status });
      await renderForm();
      fireEvent.click(
        screen.getByRole('button', { name: 'Take a screenshot' })
      );
      expect(await screen.findByText(text)).toBeVisible();
      expect(
        screen.getByRole('button', { name: 'Choose or take an image' })
      ).toBeVisible();
    }
  );

  it('offers the picker straight away where capture is unsupported', async () => {
    mocks.supported = false;
    const canvas = document.createElement('canvas');
    mocks.imageToCanvas.mockResolvedValue(canvas);
    await renderForm();
    const clicked = vi.spyOn(HTMLInputElement.prototype, 'click');
    fireEvent.click(
      screen.getByRole('button', { name: 'Choose or take an image' })
    );
    expect(clicked).toHaveBeenCalled();
    expect(mocks.capture).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId('screenshot-input'), {
      target: { files: [png('photo.png')] },
    });
    expect(await screen.findByTestId('editor')).toBeVisible();
  });

  it.each([
    [
      'a non-image file',
      new File(['x'], 'doc.pdf', { type: 'application/pdf' }),
      null,
    ],
    ['an undecodable image', png('broken.png'), null],
  ])('rejects %s from the picker', async (_label, file, canvas) => {
    mocks.supported = false;
    mocks.imageToCanvas.mockResolvedValue(canvas);
    await renderForm();
    fireEvent.change(screen.getByTestId('screenshot-input'), {
      target: { files: [file] },
    });
    expect(await screen.findByText(/This image cannot be used/)).toBeVisible();
    expect(screen.queryByTestId('editor')).toBeNull();
  });

  it('ignores an empty picker selection', async () => {
    mocks.supported = false;
    await renderForm();
    fireEvent.change(screen.getByTestId('screenshot-input'), {
      target: { files: [] },
    });
    expect(screen.queryByText(/cannot be used/)).toBeNull();
  });
});

describe('spam check', () => {
  it('blocks sending and shows the e-mail fallback when it cannot load', async () => {
    mocks.turnstile.status = 'failed';
    mocks.feedbackEmail = 'help@example.test';
    await renderForm();
    fireEvent.change(screen.getByLabelText('Short title'), {
      target: { value: 'Hello there' },
    });
    expect(screen.getByRole('button', { name: 'Send report' })).toBeDisabled();
    const link = screen.getByRole('link', { name: 'Write to us by e-mail' });
    await waitFor(() =>
      expect(link.getAttribute('href')).toContain('Hello%20there')
    );
    const href = link.getAttribute('href') ?? '';
    expect(href.startsWith('mailto:help@example.test?')).toBe(true);
    expect(new URL(href).searchParams.get('body')).toBe('');
  });

  it('links to GitHub issues when no mailbox is configured', async () => {
    mocks.turnstile.status = 'unconfigured';
    await renderForm();
    expect(
      screen.getByRole('link', { name: 'Open an issue on GitHub' })
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Send report' })).toBeDisabled();
  });
});

describe('variants', () => {
  it('shows Cancel in the dialog only', async () => {
    const onClose = vi.fn();
    const { unmount } = await renderForm({ variant: 'dialog', onClose });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    unmount();
    await renderForm({ variant: 'sheet' });
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Add a file' })).toBeVisible();
  });
});
