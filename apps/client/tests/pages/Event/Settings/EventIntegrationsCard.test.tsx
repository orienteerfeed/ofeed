import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TFunction } from 'i18next';
import { forwardRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@/utils', () => ({ toast: mocks.toast }));
vi.mock('@/assets/icons', () => ({
  ConnectorIcon: () => <svg aria-hidden />,
  OChecklistIcon: () => <svg aria-hidden />,
}));
vi.mock('qrcode.react', () => ({
  QRCodeCanvas: forwardRef<HTMLCanvasElement>((_props, ref) => (
    <canvas ref={ref} data-testid="qr" />
  )),
}));

import { EventIntegrationsCard } from '@/pages/Event/Settings/EventIntegrationsCard';

const t = ((key: string) => key) as unknown as TFunction;

function renderCard(
  props: Partial<Parameters<typeof EventIntegrationsCard>[0]> = {}
) {
  return render(
    <EventIntegrationsCard
      t={t}
      eventId="race"
      eventPassword="secret"
      eventName="Sprint"
      eventDate="4. 12. 2026"
      apiEventsEndpoint="https://api.example/rest/v1/events"
      apiBaseUrl="https://api.example"
      {...props}
    />
  );
}

function openTab(name: string) {
  const tab = screen.getByRole('tab', { name });
  fireEvent.mouseDown(tab, { button: 0 });
  fireEvent.click(tab);
}

const writeText = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  HTMLCanvasElement.prototype.toDataURL = vi.fn(
    () => 'data:image/png;base64,AAAA'
  );
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
});

afterEach(() => {
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: undefined,
  });
});

describe('EventIntegrationsCard', () => {
  it('warns when the event has no password', () => {
    renderCard({ eventPassword: '' });

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Pages.Event.Integration.Card.MissingPasswordTitle'
    );
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it('copies the O Checklist deep link and prints a branded QR sheet', () => {
    const write = vi.fn();
    const openSpy = vi.spyOn(window, 'open').mockReturnValue({
      document: { write, close: vi.fn() },
    } as unknown as Window);
    renderCard();

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Integration.Card.CopyCredentials',
      })
    );
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining('stigning.se/ofeed')
    );

    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    const html = String(write.mock.calls[0]?.[0]);
    expect(html).toContain('Pages.Event.Integration.PrintWindow.Header');
    expect(html).toContain('#0E0F12');
    expect(html).toContain('Sprint');
    openSpy.mockRestore();
  });

  it('falls back to an alert when sharing is unsupported', () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    renderCard();

    fireEvent.click(screen.getByRole('button', { name: 'Share' }));

    expect(alertSpy).toHaveBeenCalledWith(
      'Pages.Event.Settings.ShareUnsupported'
    );
    alertSpy.mockRestore();
  });

  it('shares a QR image with the Web Share API', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: share,
    });
    const ctx = {
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      fillText: vi.fn(),
      measureText: (text: string) => ({ width: text.length * 20 }),
      fillStyle: '',
      font: '',
      textAlign: '',
    };
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    renderCard({ eventName: 'A very long event name' });

    fireEvent.click(screen.getByRole('button', { name: 'Share' }));

    await waitFor(() => expect(share).toHaveBeenCalled());
    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Pages.Event.Integration.Card.Navigator.Title',
      })
    );
    expect(ctx.fillStyle).toBe('#0E0F12');
    getContext.mockRestore();
  });

  it('opens the app deep link', () => {
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...original, assign, origin: original.origin },
    });
    renderCard();

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Integration.Card.OpenApp',
      })
    );

    expect(assign).toHaveBeenCalledWith(
      expect.stringContaining('stigning.se/ofeed')
    );
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: original,
    });
  });

  it('leaves QuickEvent and MeOS to the Data source tab', () => {
    renderCard();
    expect(screen.queryByRole('tab', { name: 'QuickEvent' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'MeOS' })).toBeNull();
    expect(
      screen.getByRole('tab', { name: 'O Checklist' })
    ).toBeInTheDocument();
  });

  it('shares the SI Droid Connector panel actions', () => {
    renderCard();
    openTab('SI Droid Connector');

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Integration.Card.CopyCredentials',
      })
    );
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining('stigning.se/connector')
    );
  });
});
