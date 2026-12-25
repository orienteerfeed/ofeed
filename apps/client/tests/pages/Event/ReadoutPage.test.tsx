import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/i18n/locales/en/translation.json';

const enqueue = vi.hoisted(() => vi.fn());
const readouts = vi.hoisted(() => ({
  data: undefined as unknown[] | undefined,
  error: null as Error | null,
}));

const source = vi.hoisted(() => ({ value: null as string | null }));
vi.mock('@/hooks/useEvent', () => ({
  useEvent: () => ({
    event: {
      name: 'Test Race',
      timezone: 'Europe/Prague',
      date: '2026-12-12T09:00:00.000Z',
      classes: [{ id: 1, name: 'D21' }],
      dataSource: source.value,
    },
    loading: false,
  }),
}));
const access = vi.hoisted(() => ({ allowed: true }));
vi.mock('@/hooks/useEventAccess', () => ({
  useEventAccess: () => ({
    loading: false,
    error: null,
    roles: [],
    organizationId: null,
    can: () => access.allowed,
  }),
}));
vi.mock('@/hooks/useOfflineSync', () => ({
  useOfflineSync: () => ({
    ready: true,
    journal: { deviceId: 'web-test' },
    enqueue,
    retryNow: vi.fn(),
    indicator: {
      state: 'ONLINE_SYNCED',
      severity: 'ok',
      values: { pending: 0, conflicts: 0, rejected: 0 },
    },
  }),
}));
vi.mock('@/pages/Event/Readout/useEventReadouts', () => ({
  useEventReadouts: () => readouts,
}));
const receipt = vi.hoisted(() => ({
  data: undefined as unknown,
  requested: [] as Array<string | null>,
}));
vi.mock('@/pages/Event/Readout/useReadoutReceipt', () => ({
  useReadoutReceipt: (_eventId: string, readoutId: string | null) => {
    receipt.requested.push(readoutId);
    return { data: readoutId === null ? undefined : receipt.data };
  },
  useLoadReadoutReceipt: () => async (readoutId: string) => {
    const data = receipt.data as { commandId: string } | undefined;
    if (data?.commandId !== readoutId) throw new Error('Not found');
    return data;
  },
}));
const printer = vi.hoisted(() => ({ print: vi.fn() }));
vi.mock('@/pages/Event/Readout/print-receipt', async importOriginal => ({
  ...(await importOriginal<
    typeof import('@/pages/Event/Readout/print-receipt')
  >()),
  printReceipt: printer.print,
}));
vi.mock('@/stores/auth/auth-store', () => ({
  useUser: () => ({ id: 7, email: 'a@example.test' }),
}));
vi.mock('@apollo/client/react', () => ({
  useQuery: () => ({ data: undefined, loading: false, error: undefined }),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => {
      const value = key
        .split('.')
        .reduce(
          (current: unknown, part) =>
            (current as Record<string, unknown>)?.[part],
          en
        );
      if (typeof value !== 'string') return key;
      return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
        String(options?.[name] ?? '')
      );
    },
    i18n: { language: 'en' },
  }),
}));
vi.mock('@tanstack/react-router', () => ({
  useParams: () => ({ eventId: 'race' }),
}));
vi.mock('@/templates/EventManageLayout', () => ({
  EventManageLayout: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('@/components/molecules', async importOriginal => ({
  ...(await importOriginal<typeof import('@/components/molecules')>()),
  ConnectionIndicator: () => <div role="status">sync</div>,
}));

import { EventReadoutPage } from '@/pages/Event/Readout/EventReadoutPage';

const page = en.Pages.Readout;

beforeEach(() => {
  vi.clearAllMocks();
  readouts.data = [];
  readouts.error = null;
  receipt.data = undefined;
  receipt.requested = [];
  window.localStorage.clear();
  access.allowed = true;
  source.value = null;
  let n = 0;
  enqueue.mockImplementation(async () => ({
    commandId: `00000000-0000-4000-8000-00000000000${++n}`,
  }));
});

describe('data source', () => {
  it.each(['QUICKEVENT', 'MEOS', 'IOF_XML'])(
    'closes the readout when %s owns the results',
    value => {
      source.value = value;
      render(<EventReadoutPage />);
      expect(screen.getByRole('status')).toHaveTextContent(
        /The data source is .*timing software reads the cards/
      );
      expect(
        screen.queryByRole('button', { name: page.Station.Simulator })
      ).not.toBeInTheDocument();
    }
  );

  it.each(['OFEED', 'ORIS'])('keeps the readout for %s', value => {
    source.value = value;
    render(<EventReadoutPage />);
    expect(
      screen.getByRole('button', { name: page.Station.Simulator })
    ).toBeEnabled();
  });
});

describe('EventReadoutPage', () => {
  it('reads a simulated card and saves it to the offline journal', async () => {
    render(<EventReadoutPage />);
    // jsdom has no Web Serial: the USB connect button is disabled with a hint.
    expect(
      screen.getByRole('button', { name: page.Station.Connect })
    ).toBeDisabled();
    expect(screen.getByText(page.Station.Unsupported)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: page.Station.ConnectBluetooth })
    ).toBeDisabled();
    expect(
      screen.getByText(page.Station.BluetoothUnsupported)
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: page.Station.Simulator })
    );
    await screen.findByText(new RegExp(page.Station.Phase.ready));
    fireEvent.change(screen.getByLabelText(page.Station.SimulatedCard), {
      target: { value: '8007777' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: page.Station.Simulate })
    );

    const local = screen.getByRole('region', { name: page.Local.Title });
    await waitFor(() =>
      expect(
        within(local).getByText(page.Local.Status.RECORDED)
      ).toBeInTheDocument()
    );
    expect(within(local).getByText('8007777')).toBeInTheDocument();
    expect(within(local).getByText('0:44:55')).toBeInTheDocument();
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 7,
        commandType: 'timing.readout.record',
        aggregateId: 'si:8007777',
        payload: expect.objectContaining({ transponderId: 'si:8007777' }),
      })
    );

    fireEvent.click(
      screen.getByRole('button', { name: page.Station.Disconnect })
    );
    await screen.findByText(page.Station.Phase.disconnected);
  });

  it('rejects an invalid simulated card number', async () => {
    render(<EventReadoutPage />);
    fireEvent.click(
      screen.getByRole('button', { name: page.Station.Simulator })
    );
    await screen.findByText(new RegExp(page.Station.Phase.ready));
    fireEvent.change(screen.getByLabelText(page.Station.SimulatedCard), {
      target: { value: 'abc' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: page.Station.Simulate })
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      page.Station.InvalidCard
    );
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('lists server readouts and opens assignment for unknown cards', async () => {
    readouts.data = [
      {
        id: 'r1',
        commandId: '00000000-0000-4000-8000-0000000000aa',
        transponderId: 'si:8001234',
        deviceId: 'web-x',
        readAt: '2026-12-12T10:00:00.000Z',
        status: 'UNKNOWN_CARD',
        punchCount: 9,
        competitor: null,
      },
      {
        id: 'r2',
        commandId: '00000000-0000-4000-8000-0000000000bb',
        transponderId: 'si:8001235',
        deviceId: 'web-x',
        readAt: '2026-12-12T10:01:00.000Z',
        status: 'ASSIGNED',
        punchCount: 10,
        competitor: {
          id: 3,
          firstname: 'Jana',
          lastname: 'Nováková',
          registration: 'ABC1234',
          className: 'D21',
          status: 'MissingPunch',
          time: 1830,
        },
      },
    ];
    render(<EventReadoutPage />);
    const server = screen.getByRole('region', { name: page.Server.Title });
    expect(within(server).getByText('Nováková Jana (D21)')).toBeInTheDocument();
    // The result of the readout, not only the assignment, is visible.
    expect(
      within(server).getByText(`${page.Receipt.Status.MissingPunch} 30:30`)
    ).toBeInTheDocument();
    fireEvent.click(
      within(server).getAllByRole('button', { name: page.Receipt.Show })[1]!
    );
    expect(receipt.requested.at(-1)).toBe('r2');
    expect(
      within(server).getByText(page.Server.Status.UNKNOWN_CARD)
    ).toBeInTheDocument();
    const assign = within(server).getAllByRole('button', {
      name: page.Server.Assign,
    });
    expect(assign).toHaveLength(1);
    fireEvent.click(assign[0]!);
    expect(await screen.findByRole('dialog')).toHaveTextContent(
      page.Assign.Description.replace('{{card}}', '8001234')
    );
  });

  it('shows and optionally prints the receipt of the card just read', async () => {
    receipt.data = {
      readoutId: 'r9',
      commandId: '00000000-0000-4000-8000-000000000001',
      transponderId: 'si:8007777',
      readAt: '2026-12-12T10:00:00.000Z',
      readoutStatus: 'ASSIGNED',
      timeZone: 'Europe/Prague',
      rentalCard: false,
      competitor: {
        id: 3,
        firstname: 'Jana',
        lastname: 'Nováková',
        registration: 'ABC1234',
        bibNumber: null,
        organisation: null,
        className: 'D21',
      },
      result: {
        status: 'MissingPunch',
        evaluatedStatus: 'MissingPunch',
        statusKept: false,
        resultsWritten: true,
        course: null,
        startMs: null,
        finishMs: null,
        officialTimeMs: 1_800_000,
        position: null,
        behindMs: null,
        finishedCount: 1,
        finishLeg: null,
        lossToBestSplitsMs: null,
        paceMsPerKm: null,
        splits: [],
        extraPunches: [],
        reasons: [{ code: 'MISSING_CONTROL', position: 2, controlCode: 32 }],
      },
      card: null,
    };
    render(<EventReadoutPage />);
    const panel = screen.getByRole('region', { name: page.Receipt.Title });
    fireEvent.click(
      within(panel).getByRole('switch', { name: page.Receipt.AutoPrint })
    );
    expect(window.localStorage.getItem('ofeed.readout.autoPrint')).toBe('1');
    // Switching it on does not print the receipt already shown.
    expect(printer.print).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('button', { name: page.Station.Simulator })
    );
    await screen.findByText(new RegExp(page.Station.Phase.ready));
    fireEvent.click(
      screen.getByRole('button', { name: page.Station.Simulate })
    );
    await waitFor(() =>
      expect(receipt.requested.at(-1)).toBe(
        '00000000-0000-4000-8000-000000000001'
      )
    );
    expect(
      within(panel).getByText('Control 32 is missing (no. 2 on the course)')
    ).toBeInTheDocument();
    await waitFor(() => expect(printer.print).toHaveBeenCalledTimes(1));
    expect(printer.print.mock.calls[0]![0]).toContain('Nováková Jana');
  });

  it('makes a test print and remembers the printer', async () => {
    render(<EventReadoutPage />);
    const panel = screen.getByRole('region', { name: page.Receipt.Title });
    fireEvent.click(
      within(panel).getByRole('button', { name: page.Printer.TestPrint })
    );
    await waitFor(() => expect(printer.print).toHaveBeenCalledTimes(1));
    expect(printer.print.mock.calls[0]![0]).toContain('Příkladná Žofie');
    expect(within(panel).queryByRole('alert')).toBeNull();

    printer.print.mockImplementationOnce(() => {
      throw new Error('No printer');
    });
    fireEvent.click(
      within(panel).getByRole('button', { name: page.Printer.TestPrint })
    );
    expect(await within(panel).findByRole('alert')).toHaveTextContent(
      'No printer'
    );
  });

  it('offers the direct connection when chosen on this device', () => {
    window.localStorage.setItem(
      'ofeed.readout.printer',
      JSON.stringify({
        output: 'escpos',
        paper: 58,
        mode: 'text',
        baudRate: 115200,
        cut: false,
      })
    );
    render(<EventReadoutPage />);
    const panel = screen.getByRole('region', { name: page.Receipt.Title });
    // jsdom has no Web Serial.
    expect(
      within(panel).getByRole('button', { name: page.Printer.Connect })
    ).toBeDisabled();
    expect(
      within(panel).getByRole('button', { name: page.Printer.TestPrint })
    ).toBeDisabled();
    expect(within(panel).getByText(page.Printer.HintEscPos)).toBeVisible();
  });

  it('asks for the address of a network printer and keeps older settings', () => {
    // Stored before the network output existed: no address.
    window.localStorage.setItem(
      'ofeed.readout.printer',
      JSON.stringify({
        output: 'network',
        paper: 58,
        mode: 'text',
        baudRate: 115200,
        cut: false,
      })
    );
    render(<EventReadoutPage />);
    const panel = screen.getByRole('region', { name: page.Receipt.Title });
    const address = within(panel).getByLabelText(page.Printer.Address);
    const test = within(panel).getByRole('button', {
      name: page.Printer.TestPrint,
    });
    expect(within(panel).getByText(page.Printer.HintNetwork)).toBeVisible();
    expect(test).toBeDisabled();
    expect(address).toHaveAttribute('aria-invalid', 'false');

    fireEvent.change(address, { target: { value: 'ftp://printer' } });
    expect(address).toHaveAttribute('aria-invalid', 'true');
    expect(test).toBeDisabled();

    fireEvent.change(address, { target: { value: '192.168.1.50' } });
    expect(test).toBeEnabled();
    expect(
      JSON.parse(window.localStorage.getItem('ofeed.readout.printer') ?? '')
    ).toMatchObject({ output: 'network', address: '192.168.1.50', paper: 58 });
  });

  it('removes a readout after confirmation', async () => {
    readouts.data = [
      {
        id: 'r2',
        commandId: '00000000-0000-4000-8000-0000000000bb',
        transponderId: 'si:8001235',
        deviceId: 'web-x',
        readAt: '2026-12-12T10:01:00.000Z',
        status: 'ASSIGNED',
        punchCount: 10,
        competitor: {
          id: 3,
          firstname: 'Jana',
          lastname: 'Nováková',
          registration: 'ABC1234',
          className: 'D21',
          status: 'OK',
          time: 1830,
        },
      },
    ];
    render(<EventReadoutPage />);
    const server = screen.getByRole('region', { name: page.Server.Title });
    fireEvent.click(
      within(server).getByRole('button', { name: page.Void.Action })
    );
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Nováková Jana (D21)');
    expect(dialog).toHaveTextContent(page.Void.Kept);

    // Cancelling changes nothing.
    fireEvent.click(
      within(dialog).getByRole('button', { name: page.Void.Cancel })
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(enqueue).not.toHaveBeenCalled();

    fireEvent.click(
      within(server).getByRole('button', { name: page.Void.Action })
    );
    const confirm = await screen.findByRole('alertdialog');
    fireEvent.change(within(confirm).getByLabelText(page.Void.Reason), {
      target: { value: '  Wrong card  ' },
    });
    fireEvent.click(
      within(confirm).getByRole('button', { name: page.Void.Confirm })
    );
    await waitFor(() =>
      expect(enqueue).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: 7,
          commandType: 'readout.void',
          aggregateId: '00000000-0000-4000-8000-0000000000bb',
          payload: {
            readoutCommandId: '00000000-0000-4000-8000-0000000000bb',
            reason: 'Wrong card',
          },
        })
      )
    );
    // Hidden at once, before the next refresh from OFeed.
    expect(await screen.findByText(page.Server.Empty)).toBeInTheDocument();
  });

  it('offers no removal without the readout permission', () => {
    access.allowed = false;
    readouts.data = [
      {
        id: 'r1',
        commandId: '00000000-0000-4000-8000-0000000000aa',
        transponderId: 'si:8001234',
        deviceId: 'web-x',
        readAt: '2026-12-12T10:00:00.000Z',
        status: 'UNKNOWN_CARD',
        punchCount: 9,
        competitor: null,
      },
    ];
    render(<EventReadoutPage />);
    expect(screen.queryByRole('button', { name: page.Void.Action })).toBeNull();
  });

  it('explains when OFeed is unreachable', () => {
    readouts.error = new Error('Failed to fetch');
    render(<EventReadoutPage />);
    expect(screen.getByText(page.Server.Unavailable)).toBeInTheDocument();
  });

  it('disables the station without the readout permission', () => {
    access.allowed = false;
    render(<EventReadoutPage />);
    expect(
      screen.getByRole('button', { name: page.Station.Simulator })
    ).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      page.Station.NoPermission
    );
  });
});
