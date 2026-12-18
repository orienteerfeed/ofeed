import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { DocumentNode } from 'graphql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  queries: {} as Record<string, unknown>,
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>,
  refetch: vi.fn(),
}));

const operationName = (doc: DocumentNode) => {
  const definition = doc.definitions[0];
  return definition && 'name' in definition && definition.name
    ? definition.name.value
    : '';
};

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
vi.mock('@/templates/AdminPageLayout', async () => ({
  AdminPageLayout: (await import('./admin-test-support')).AdminPageLayoutStub,
}));
vi.mock(
  '@/components/ui/select',
  async () => (await import('./admin-test-support')).selectModule
);
vi.mock('@apollo/client/react', () => ({
  useQuery: (doc: DocumentNode, options?: { skip?: boolean }) => {
    const name = operationName(doc);
    if (options?.skip) {
      return { data: undefined, loading: false, refetch: mocks.refetch };
    }
    return {
      data: mocks.queries[name],
      loading: false,
      error: undefined,
      refetch: mocks.refetch,
    };
  },
  useMutation: (doc: DocumentNode) => {
    const name = operationName(doc);
    mocks.mutations[name] ??= vi.fn().mockResolvedValue({ data: {} });
    return [mocks.mutations[name]];
  },
}));

import { AdminSystemDevicesPage } from '@/pages/Admin/AdminSystemDevicesPage';

const radio = (overrides: Record<string, unknown> = {}) => ({
  id: 'r1',
  name: 'Finish radio',
  sourceType: 'yaroc',
  macAddress: 'aa:bb:cc:dd:ee:ff',
  intervalSeconds: 60,
  brokerProfile: 'default',
  meshtasticChannel: null,
  archived: false,
  eventId: null,
  eventName: null,
  eventDate: null,
  lastSeenAt: null,
  collectionState: 'stopped',
  collectionError: null,
  ...overrides,
});

beforeEach(() => {
  mocks.queries = {
    AdminSystemRadios: {
      adminSystemRadios: {
        devices: [
          radio(),
          radio({
            id: 'r2',
            name: 'Start radio',
            sourceType: 'meshtastic',
            meshtasticChannel: 'ofeed',
            eventId: 'evt-1',
            eventName: 'Sprint Cup',
            eventDate: '2026-12-04T09:00:00.000Z',
            lastSeenAt: '2026-12-04T08:00:00.000Z',
            collectionError: 'Broker unreachable',
          }),
          radio({ id: 'r3', name: 'Old radio', archived: true }),
        ],
        brokerProfiles: ['default', 'eu'],
        available: true,
      },
    },
    AdminSystemRadioEvents: {
      adminSystemRadioEvents: [
        { id: 'evt-1', name: 'Sprint Cup', date: '2026-12-04T09:00:00.000Z' },
      ],
    },
    AdminSystemRadioCollection: {
      adminSystemRadioCollection: {
        eventId: 'evt-1',
        timezone: 'Europe/Prague',
        state: 'stopped',
        until: null,
        error: 'Last run failed',
        settings: { hours: 24, checkCode: 3, startCode: 1, finishCode: 2 },
      },
    },
  };
  mocks.mutations = {};
  mocks.refetch.mockResolvedValue({});
});
afterEach(() => vi.clearAllMocks());

describe('AdminSystemDevicesPage', () => {
  it('lists radios and filters by search and status', () => {
    render(<AdminSystemDevicesPage />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Pages.Admin.SystemDevices.Title',
      })
    ).toBeInTheDocument();
    expect(screen.getByText('Finish radio')).toBeInTheDocument();
    expect(screen.getByText('Broker unreachable')).toBeInTheDocument();

    fireEvent.change(
      screen.getByLabelText('Pages.Admin.SystemDevices.SearchDevices'),
      { target: { value: 'start' } }
    );
    expect(screen.queryByText('Finish radio')).not.toBeInTheDocument();
    expect(screen.getByText('Start radio')).toBeInTheDocument();
    fireEvent.change(
      screen.getByLabelText('Pages.Admin.SystemDevices.SearchDevices'),
      { target: { value: '' } }
    );

    fireEvent.click(
      screen.getByRole('option', { name: 'Pages.Admin.SystemDevices.archived' })
    );
    expect(screen.getByText('Old radio')).toBeInTheDocument();
    expect(screen.queryByText('Finish radio')).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('option', {
        name: 'Pages.Admin.SystemDevices.assigned',
      })
    );
    expect(screen.getByText('Start radio')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('option', {
        name: 'Pages.Admin.SystemDevices.unassigned',
      })
    );
    expect(screen.getByText('Finish radio')).toBeInTheDocument();
    fireEvent.change(
      screen.getByLabelText('Pages.Admin.SystemDevices.SearchDevices'),
      { target: { value: 'zzz' } }
    );
    expect(
      screen.getByText('Pages.Admin.SystemDevices.Empty')
    ).toBeInTheDocument();
  });

  it('selects an event, configures and starts collection', async () => {
    render(<AdminSystemDevicesPage />);
    fireEvent.change(
      screen.getByLabelText('Pages.Admin.SystemDevices.SearchEvents'),
      { target: { value: 'Spr' } }
    );
    fireEvent.click(screen.getByRole('button', { name: /^Sprint Cup ·/ }));

    expect(await screen.findByText('Last run failed')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Pages.Insights.Devices.Check'), {
      target: { value: '31' },
    });

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Insights.Devices.SaveSettings',
      })
    );
    await waitFor(() =>
      expect(mocks.mutations.SaveSystemRadioCollection).toHaveBeenCalledWith({
        variables: {
          eventId: 'evt-1',
          input: expect.objectContaining({ checkCode: 31 }),
        },
      })
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Admin.SystemDevices.StartCollection',
      })
    );
    await waitFor(() =>
      expect(mocks.mutations.StartSystemRadioCollection).toHaveBeenCalled()
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Admin.SystemDevices.Assign' })
    );
    await waitFor(() =>
      expect(mocks.mutations.AssignSystemRadioDevice).toHaveBeenCalledWith({
        variables: { id: 'r1', eventId: 'evt-1' },
      })
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Admin.SystemDevices.Unassign' })
    );
    await waitFor(() =>
      expect(mocks.mutations.AssignSystemRadioDevice).toHaveBeenCalledWith({
        variables: { id: 'r2', eventId: null },
      })
    );
    expect(mocks.refetch).toHaveBeenCalled();
  });

  it('stops a running collection', async () => {
    mocks.queries.AdminSystemRadioCollection = {
      adminSystemRadioCollection: {
        eventId: 'evt-1',
        timezone: 'Europe/Prague',
        state: 'running',
        until: '2099-01-01T00:00:00.000Z',
        error: null,
        settings: { hours: 24, checkCode: 3, startCode: 1, finishCode: 2 },
      },
    };
    render(<AdminSystemDevicesPage />);
    fireEvent.click(screen.getByRole('button', { name: /^Sprint Cup ·/ }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Pages.Admin.SystemDevices.StopCollection',
      })
    );
    await waitFor(() =>
      expect(mocks.mutations.StopSystemRadioCollection).toHaveBeenCalledWith({
        variables: { eventId: 'evt-1' },
      })
    );
  });

  it('adds, edits, archives a radio and surfaces failures', async () => {
    render(<AdminSystemDevicesPage />);

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Admin.SystemDevices.AddDevice',
      })
    );
    await screen.findByRole('dialog');
    fireEvent.change(screen.getByLabelText('Pages.Insights.Devices.Name'), {
      target: { value: 'Mesh 1' },
    });
    fireEvent.click(screen.getByRole('option', { name: 'Meshtastic' }));
    fireEvent.change(screen.getByLabelText('MAC / ID'), {
      target: { value: '!a1b2c3d4' },
    });
    fireEvent.change(screen.getByLabelText('Pages.Insights.Devices.Channel'), {
      target: { value: 'ofeed' },
    });
    fireEvent.click(screen.getByRole('option', { name: 'eu' }));
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Admin.SystemDevices.SaveDevice',
      })
    );
    await waitFor(() =>
      expect(mocks.mutations.SaveSystemRadioDevice).toHaveBeenCalledWith({
        variables: {
          id: null,
          input: expect.objectContaining({
            name: 'Mesh 1',
            sourceType: 'meshtastic',
            brokerProfile: 'eu',
          }),
        },
      })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(
      screen.getAllByRole('button', {
        name: 'Pages.Admin.SystemDevices.Edit',
      })[0]!
    );
    expect(
      await screen.findByLabelText('Pages.Insights.Devices.Name')
    ).toHaveValue('Finish radio');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Admin.SystemDevices.Archive' })
    );
    await waitFor(() =>
      expect(mocks.mutations.ArchiveSystemRadioDevice).toHaveBeenCalledWith({
        variables: { id: 'r1', archived: true },
      })
    );

    mocks.refetch.mockRejectedValueOnce(new Error('inventory failed'));
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Insights.Devices.Refresh' })
    );
    expect(await screen.findByText('inventory failed')).toBeInTheDocument();

    mocks.refetch.mockRejectedValueOnce('plain');
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Insights.Devices.Refresh' })
    );
    expect(
      await screen.findByText('Pages.Admin.SystemDevices.Error')
    ).toBeInTheDocument();
  });
});
