import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EventShareQr } from '@/components/molecules/EventShareQr';
import { toast } from '@/utils';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@/utils', () => ({ toast: vi.fn() }));

const URL_VALUE = 'https://ofeed.test/e/event-1';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

function setSmallScreen(matches: boolean) {
  vi.mocked(window.matchMedia).mockImplementation(
    query =>
      ({
        matches,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }) as MediaQueryList
  );
}

const openTrigger = () =>
  fireEvent.click(
    screen.getByRole('button', { name: 'Pages.Event.Share.Trigger' })
  );

let clipboardWrite: ReturnType<typeof vi.fn>;
let anchorClick: ReturnType<typeof vi.spyOn>;
let downloaded: { href: string; name: string } | null;

beforeEach(() => {
  setSmallScreen(false);
  clipboardWrite = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: clipboardWrite },
  });
  downloaded = null;
  anchorClick = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(function (this: HTMLAnchorElement) {
      downloaded = { href: this.href, name: this.download };
    });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  vi.restoreAllMocks();
  setSmallScreen(false);
});

describe('EventShareQr (desktop popover)', () => {
  it('shows the QR code, the URL and closes again', async () => {
    render(<EventShareQr url={URL_VALUE} fileName="ofeed-event-1-qr" />);
    const trigger = screen.getByRole('button', {
      name: 'Pages.Event.Share.Trigger',
    });
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    expect(trigger).toHaveTextContent('QR');

    openTrigger();
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAccessibleName('Pages.Event.Share.Title');
    const qr = screen.getByRole('img', { name: 'Pages.Event.Share.QrAlt' });
    const logo = qr.querySelector('image');
    expect(logo?.getAttribute('href')).toMatch(/^data:image\/svg\+xml/);
    expect(screen.getByTestId('event-share-url')).toHaveTextContent(
      'ofeed.test/e/event-1'
    );
    expect(screen.getByTestId('event-share-url')).toHaveAttribute(
      'title',
      URL_VALUE
    );

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
  });

  it('copies the link and reports success', async () => {
    render(<EventShareQr url={URL_VALUE} />);
    openTrigger();
    fireEvent.click(await screen.findByRole('button', { name: 'CopyLink' }));
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledWith(URL_VALUE));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Pages.Event.Link.Toast.CopySuccessDescription',
        })
      )
    );
  });

  it('reports a failed copy', async () => {
    clipboardWrite.mockRejectedValue(new Error('denied'));
    render(<EventShareQr url={URL_VALUE} />);
    openTrigger();
    fireEvent.click(await screen.findByRole('button', { name: 'CopyLink' }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: 'Pages.Event.Share.CopyError',
        variant: 'error',
      })
    );
  });

  it('downloads the QR code as a PNG', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(PNG);
    render(<EventShareQr url={URL_VALUE} fileName="ofeed-event-1-qr" />);
    openTrigger();
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Pages.Event.Share.DownloadPng',
      })
    );
    expect(anchorClick).toHaveBeenCalledTimes(1);
    expect(downloaded).toEqual({ href: PNG, name: 'ofeed-event-1-qr.png' });
  });

  it('reports a failed download', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
      () => {
        throw new Error('tainted');
      }
    );
    render(<EventShareQr url={URL_VALUE} />);
    openTrigger();
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Pages.Event.Share.DownloadPng',
      })
    );
    expect(toast).toHaveBeenCalledWith({
      title: 'Pages.Event.Share.DownloadError',
      variant: 'error',
    });
    expect(anchorClick).not.toHaveBeenCalled();
  });
});

describe('EventShareQr (mobile bottom sheet)', () => {
  it('opens a titled sheet with both actions and closes it', async () => {
    setSmallScreen(true);
    render(<EventShareQr url={URL_VALUE} />);
    openTrigger();
    const sheet = await screen.findByRole('dialog', {
      name: 'Pages.Event.Share.Title',
    });
    expect(sheet).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Pages.Event.Share.DownloadPng' })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
  });
});
