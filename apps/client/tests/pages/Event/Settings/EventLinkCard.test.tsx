import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { TFunction } from 'i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  patch: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('@/hooks', () => ({
  useApi: () => ({ get: mocks.get, patch: mocks.patch }),
}));
vi.mock('@/utils', () => ({ toast: mocks.toast }));
vi.mock('qrcode.react', () => ({
  QRCodeCanvas: () => <canvas data-testid="qr" />,
}));

import { EventLinkCard } from '@/pages/Event/Settings/EventLinkCard';

const t = ((key: string) => key) as unknown as TFunction;

function renderCard(props: Partial<Parameters<typeof EventLinkCard>[0]> = {}) {
  return render(
    <EventLinkCard
      t={t}
      eventId="race-id"
      eventName="Sprint"
      eventLocation="Brno"
      eventDateFormatted="4. 12. 2026"
      {...props}
    />
  );
}

function slugInput() {
  return screen.getByLabelText('Pages.Event.Link.Card.Slug.Label');
}

beforeEach(() => {
  vi.clearAllMocks();
  HTMLCanvasElement.prototype.toDataURL = vi.fn(
    () => 'data:image/png;base64,AAAA'
  );
});

afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: undefined,
  });
});

describe('EventLinkCard slug', () => {
  it('shows the help text for an event without a slug', () => {
    renderCard();

    expect(
      screen.getByText('Pages.Event.Link.Card.Slug.Help')
    ).toBeInTheDocument();
    expect(screen.getByText(/race-id/)).toBeInTheDocument();
  });

  it('rejects a slug that is too short', async () => {
    renderCard();

    fireEvent.change(slugInput(), { target: { value: 'abc' } });
    fireEvent.blur(slugInput());

    expect(
      await screen.findByText('Pages.Event.Link.Card.Slug.Invalid')
    ).toBeInTheDocument();
    expect(slugInput()).toHaveAttribute('aria-invalid', 'true');
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it('normalises, checks and saves an available slug', async () => {
    const onSlugUpdated = vi.fn();
    mocks.get.mockResolvedValue({
      data: { slug: 'zimni-liga', available: true, reason: null },
    });
    mocks.patch.mockResolvedValue({
      data: { id: 'race-id', slug: 'zimni-liga' },
    });
    renderCard({ onSlugUpdated });

    fireEvent.change(slugInput(), { target: { value: 'Zimní Liga' } });
    fireEvent.blur(slugInput());

    await waitFor(() => expect(onSlugUpdated).toHaveBeenCalled());
    expect(slugInput()).toHaveValue('zimni-liga');
    expect(
      screen.getByText('Pages.Event.Link.Card.Slug.Available')
    ).toBeInTheDocument();
    expect(screen.getByText(/zimni-liga$/)).toBeInTheDocument();
  });

  it('reports an unavailable slug', async () => {
    mocks.get.mockResolvedValue({
      data: { slug: 'taken-slug', available: false, reason: 'taken' },
    });
    renderCard();

    fireEvent.change(slugInput(), { target: { value: 'taken-slug' } });
    fireEvent.blur(slugInput());

    expect(
      await screen.findByText('Pages.Event.Link.Card.Slug.Unavailable')
    ).toBeInTheDocument();
    expect(mocks.patch).not.toHaveBeenCalled();
  });

  it('reports an error when the availability check fails', async () => {
    mocks.get.mockRejectedValue(new Error('offline'));
    renderCard();

    fireEvent.change(slugInput(), { target: { value: 'valid-slug' } });
    fireEvent.blur(slugInput());

    expect(
      await screen.findByText('Pages.Event.Link.Card.Slug.Error')
    ).toBeInTheDocument();
  });

  it('keeps the saved slug when it is unchanged', async () => {
    renderCard({ eventSlug: 'saved-slug' });

    fireEvent.change(slugInput(), { target: { value: 'other' } });
    expect(
      screen.getByText('Pages.Event.Link.Card.Slug.Help')
    ).toBeInTheDocument();
    fireEvent.change(slugInput(), { target: { value: 'saved-slug' } });
    fireEvent.blur(slugInput());

    expect(
      await screen.findByText('Pages.Event.Link.Card.Slug.Available')
    ).toBeInTheDocument();
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it('clears a saved slug', async () => {
    const onSlugUpdated = vi.fn();
    mocks.patch.mockResolvedValue({ data: { id: 'race-id', slug: null } });
    renderCard({ eventSlug: 'saved-slug', onSlugUpdated });

    fireEvent.change(slugInput(), { target: { value: '' } });
    fireEvent.blur(slugInput());

    await waitFor(() => expect(onSlugUpdated).toHaveBeenCalled());
    expect(mocks.patch).toHaveBeenCalledWith(expect.any(String), {
      slug: null,
    });
    expect(
      screen.getByText('Pages.Event.Link.Card.Slug.Help')
    ).toBeInTheDocument();
  });

  it('reports an error when clearing the slug fails', async () => {
    mocks.patch.mockRejectedValue(new Error('offline'));
    renderCard({ eventSlug: 'saved-slug' });

    fireEvent.change(slugInput(), { target: { value: '' } });
    fireEvent.blur(slugInput());

    expect(
      await screen.findByText('Pages.Event.Link.Card.Slug.Error')
    ).toBeInTheDocument();
  });

  it('stays idle when an empty slug is left empty', () => {
    renderCard();

    fireEvent.blur(slugInput());

    expect(mocks.patch).not.toHaveBeenCalled();
    expect(
      screen.getByText('Pages.Event.Link.Card.Slug.Help')
    ).toBeInTheDocument();
  });
});

describe('EventLinkCard actions', () => {
  it('copies the link with an accessible icon button', () => {
    const writeText = vi.fn();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    renderCard();

    fireEvent.click(screen.getByRole('button', { name: 'CopyLink' }));

    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('race-id'));
    expect(mocks.toast).toHaveBeenCalled();
  });

  it('falls back to an alert when sharing is unsupported', () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    renderCard();

    fireEvent.click(screen.getByRole('button', { name: 'ShareLink' }));
    fireEvent.click(screen.getByRole('button', { name: 'ShareQR' }));

    expect(alertSpy).toHaveBeenCalledWith(
      'Pages.Event.Settings.ShareUnsupported'
    );
    expect(alertSpy).toHaveBeenCalledTimes(2);
    alertSpy.mockRestore();
  });

  it('shares the link and the QR code with the Web Share API', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: share,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ blob: async () => new Blob(['x']) })
    );
    renderCard();

    fireEvent.click(screen.getByRole('button', { name: 'ShareLink' }));
    fireEvent.click(screen.getByRole('button', { name: 'ShareQR' }));

    await waitFor(() => expect(share).toHaveBeenCalledTimes(2));
    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Sprint' })
    );
    vi.unstubAllGlobals();
  });

  it('writes a branded print document', () => {
    vi.useFakeTimers();
    const write = vi.fn();
    const printWindow = {
      document: { write, close: vi.fn() },
      focus: vi.fn(),
    };
    const openSpy = vi
      .spyOn(window, 'open')
      .mockReturnValue(printWindow as unknown as Window);
    renderCard();

    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    act(() => {
      vi.advanceTimersByTime(400);
    });

    expect(openSpy).toHaveBeenCalled();
    const html = String(write.mock.calls[0]?.[0]);
    expect(html).toContain('Pages.Event.Link.PrintWindow.Title');
    expect(html).toContain('Sprint');
    expect(html).toContain('#0E0F12');
    expect(html).toContain('Archivo');
    expect(printWindow.focus).toHaveBeenCalled();
    openSpy.mockRestore();
  });
});
