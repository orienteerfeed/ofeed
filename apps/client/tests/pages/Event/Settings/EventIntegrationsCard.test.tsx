import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TFunction } from 'i18next';
import { forwardRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type MutationOptions = {
  onCompleted: () => void;
  onError: (error: Error) => void;
};

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  create: vi.fn(),
  remove: vi.fn(),
  options: [] as MutationOptions[],
  loading: false,
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@/utils', () => ({ toast: mocks.toast }));
vi.mock('@apollo/client/react', () => ({
  useMutation: (_doc: unknown, options: MutationOptions) => {
    mocks.options.push(options);
    const isCreate = mocks.options.length % 2 === 1;
    return [isCreate ? mocks.create : mocks.remove, { loading: mocks.loading }];
  },
}));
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
      meosEventBindings={[]}
      onMeosBindingChanged={vi.fn().mockResolvedValue(undefined)}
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
  mocks.options = [];
  mocks.loading = false;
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

  it('shows QuickEvent credentials with labelled copy and visibility buttons', () => {
    renderCard();
    openTab('QuickEvent');

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Integration.Card.CopyApiBaseUrl',
      })
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Integration.Card.CopyEventId',
      })
    );
    expect(writeText).toHaveBeenCalledWith('race');

    const input = screen.getByDisplayValue('secret');
    expect(input).toHaveAttribute('type', 'password');
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Integration.Card.ShowPassword',
      })
    );
    expect(input).toHaveAttribute('type', 'text');
    expect(
      screen.getByRole('button', {
        name: 'Pages.Event.Integration.Card.HidePassword',
      })
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Event.Password.Copy' })
    );
    expect(writeText).toHaveBeenCalledWith('secret');

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Integration.Card.Tabs.QuickEvent.CopyLink',
      })
    );
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining('app=quickevent')
    );
  });

  it('creates a MeOS binding and reports the outcome', () => {
    const onMeosBindingChanged = vi.fn().mockResolvedValue(undefined);
    renderCard({ onMeosBindingChanged });
    openTab('MeOS');

    expect(
      screen.getByText('Pages.Event.Integration.Card.Tabs.MeOS.NoBinding')
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Integration.Card.Tabs.MeOS.CreateBindingButton',
      })
    );
    expect(mocks.create).toHaveBeenCalledWith({
      variables: { eventId: 'race' },
    });

    const createOptions = mocks.options.at(-2) as MutationOptions;
    createOptions.onCompleted();
    expect(onMeosBindingChanged).toHaveBeenCalled();
    createOptions.onError(new Error('fail'));
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'fail', variant: 'error' })
    );
  });

  it('lists MeOS bindings with endpoints and deletes one', () => {
    const onMeosBindingChanged = vi.fn().mockResolvedValue(undefined);
    renderCard({ meosEventBindings: [{ id: 42 }], onMeosBindingChanged });
    openTab('MeOS');

    expect(screen.getByText('42')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Integration.Card.Tabs.MeOS.MopUrl',
      })
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Integration.Card.Tabs.MeOS.MipUrl',
      })
    );
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('/mop'));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('/mip'));

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Integration.Card.Tabs.MeOS.CompetitionId',
      })
    );
    expect(writeText).toHaveBeenCalledWith('42');

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Integration.Card.ShowPassword',
      })
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Event.Password.Copy' })
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Integration.Card.Tabs.MeOS.DeleteBinding',
      })
    );
    expect(mocks.remove).toHaveBeenCalledWith({ variables: { id: 42 } });

    const deleteOptions = mocks.options.at(-1) as MutationOptions;
    deleteOptions.onCompleted();
    expect(onMeosBindingChanged).toHaveBeenCalled();
    deleteOptions.onError(new Error('nope'));
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'nope' })
    );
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
