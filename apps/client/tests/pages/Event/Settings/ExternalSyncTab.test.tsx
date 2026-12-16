import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/i18n/locales/en/translation.json';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
const toast = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useApi', () => ({ useApi: () => api }));
vi.mock('@/utils/toast', () => ({ toast }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => {
      const lookup = (path: string) =>
        path
          .split('.')
          .reduce(
            (current: unknown, part) =>
              (current as Record<string, unknown>)?.[part],
            en
          );
      const plural =
        typeof options?.count === 'number'
          ? lookup(`${key}_${options.count === 1 ? 'one' : 'other'}`)
          : undefined;
      const value = plural ?? lookup(key);
      if (typeof value !== 'string') return key;
      return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
        String(options?.[name] ?? '')
      );
    },
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));

import { ExternalSyncTab } from '@/pages/Event/Settings/ExternalSyncTab';

const summary = {
  create: 1,
  update: 0,
  unchanged: 3,
  conflict: 1,
  archive: 1,
  blockedArchive: 1,
  skipped: 0,
};

const emptyPlan = (mode = 'FULL') => ({
  mode,
  creates: [],
  updates: [],
  unchanged: [],
  conflicts: [],
  archives: [],
  blockedArchives: [],
  skipped: [],
  summary: {
    create: 0,
    update: 0,
    unchanged: 0,
    conflict: 0,
    archive: 0,
    blockedArchive: 0,
    skipped: 0,
  },
});

function preview(overrides: Record<string, unknown> = {}) {
  return {
    provider: 'ORIS',
    mode: 'FULL',
    planHash: 'a'.repeat(64),
    eventPlan: {
      ...emptyPlan(),
      conflicts: [
        {
          localId: 'race',
          externalId: '2077',
          conflicts: [
            {
              field: 'name',
              base: null,
              local: 'Local name',
              incoming: 'ORIS name',
            },
          ],
        },
      ],
      updates: [
        {
          localId: 'race',
          externalId: '2077',
          changes: [{ field: 'organizer', from: null, to: 'Klub ABC' }],
          baseline: {},
          restore: false,
        },
      ],
    },
    classPlan: {
      ...emptyPlan(),
      creates: [
        {
          externalId: '502',
          fields: { name: 'DH14', length: 2500, climb: null, fee: 150 },
          baseline: {},
        },
      ],
      updates: [
        {
          localId: 10,
          externalId: '501',
          changes: [{ field: 'length', from: null, to: 4500 }],
          baseline: {},
          restore: false,
        },
      ],
      summary: { ...emptyPlan().summary, create: 1, update: 1 },
    },
    classes: [
      { externalId: '501', name: 'D21', classId: 10, matchedBy: 'NAME' },
      { externalId: '502', name: 'DH14', classId: null, matchedBy: null },
    ],
    clubs: { ABC: 'Klub ABC' },
    plan: {
      mode: 'FULL',
      creates: [
        {
          externalId: '1',
          fields: { classExternalId: '501' },
          baseline: {},
        },
      ],
      updates: [],
      unchanged: [],
      conflicts: [
        {
          localId: 100,
          externalId: '2',
          conflicts: [
            { field: 'card', base: 8001, local: 8002, incoming: 8003 },
          ],
        },
      ],
      archives: [{ localId: 101, externalId: '3' }],
      blockedArchives: [
        {
          localId: 102,
          externalId: '4',
          reason: 'PROTECTED',
          protections: ['PAYMENTS', 'READOUTS'],
        },
      ],
      skipped: [],
      summary,
    },
    matched: [
      { externalId: '2', competitorId: 100, matchedBy: 'REGISTRATION' },
    ],
    blocked: [
      { externalId: '5', reason: 'CLASS_NOT_FOUND', classExternalId: '599' },
      { externalId: '6', reason: 'AMBIGUOUS_MATCH', candidates: 2 },
    ],
    labels: {
      '1': { name: 'Nová Jana', registration: 'ABC1234' },
      '2': { name: 'Konfliktní Petr', registration: 'ABC1235' },
      '3': { name: 'Odhlášený Karel', registration: '' },
      '4': { name: 'Zaplacená Eva', registration: '' },
      '5': { name: 'Bez Kategorie', registration: '' },
      '6': { name: 'Dvojitá Alena', registration: '' },
    },
    ...overrides,
  };
}

function renderTab() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<ExternalSyncTab eventId="race" externalEventId="2077" />, {
    wrapper,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [] });
});

const S = en.Pages.Event.Settings.Sync;
const modeRadio = (label: string) =>
  screen.getByRole('radio', { name: new RegExp(`^${label}`) });

describe('ExternalSyncTab', () => {
  it('loads a dry-run preview for the chosen mode', async () => {
    api.post.mockResolvedValue({ data: preview() });
    renderTab();
    expect(await screen.findByText(S.History.Empty)).toBeInTheDocument();
    fireEvent.click(modeRadio(S.Mode.FULL));
    fireEvent.click(screen.getByRole('button', { name: S.Preview }));

    expect(
      await screen.findByRole('heading', { name: S.Conflicts.Title })
    ).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith(
      '/rest/v1/external-sync/events/race/preview',
      { provider: 'ORIS', mode: 'FULL', resolutions: [] }
    );
    expect(screen.getByText('Nová Jana (ABC1234) · D21')).toBeInTheDocument();
    // Classes and event details come from ORIS too.
    expect(screen.getByText('DH14')).toBeInTheDocument();
    expect(
      screen.getByText(/· Length 2500 m · Entry fee 150/)
    ).toBeInTheDocument();
    expect(screen.getByText('Class D21')).toBeInTheDocument();
    expect(screen.getByText('Length: — → 4500 m')).toBeInTheDocument();
    expect(screen.getByText('Organizer: — → Klub ABC')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Odhlášený Karel')).toBeInTheDocument();
    expect(screen.getByText('payments, card readouts')).toBeInTheDocument();
    expect(
      screen.getByText('class 599 is missing in ORIS')
    ).toBeInTheDocument();
    // Existing OFeed competitors are linked, never created again.
    expect(
      screen.getByRole('heading', { name: S.Changes.Matched })
    ).toBeInTheDocument();
    expect(screen.getByText(S.MatchedBy.REGISTRATION)).toBeInTheDocument();
    expect(
      screen.getByText(
        'matches 2 competitors in OFeed; edit them so they can be told apart'
      )
    ).toBeInTheDocument();
  });

  it('re-plans with a conflict decision and lets it be undone', async () => {
    api.post.mockResolvedValueOnce({ data: preview() }).mockResolvedValue({
      data: preview({
        planHash: 'b'.repeat(64),
        plan: { ...preview().plan, conflicts: [] },
      }),
    });
    renderTab();
    fireEvent.click(modeRadio(S.Mode.FULL));
    fireEvent.click(screen.getByRole('button', { name: S.Preview }));
    fireEvent.click(await screen.findByRole('button', { name: 'ORIS: 8003' }));

    await waitFor(() =>
      expect(api.post).toHaveBeenLastCalledWith(
        '/rest/v1/external-sync/events/race/preview',
        {
          provider: 'ORIS',
          mode: 'FULL',
          resolutions: [
            {
              entity: 'COMPETITOR',
              externalId: '2',
              field: 'card',
              choose: 'INCOMING',
            },
          ],
        }
      )
    );
    expect(
      await screen.findByText(/Konfliktní Petr \(ABC1235\) · SI card/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: S.Decisions.Undo }));
    await waitFor(() =>
      expect(api.post).toHaveBeenLastCalledWith(
        '/rest/v1/external-sync/events/race/preview',
        { provider: 'ORIS', mode: 'FULL', resolutions: [] }
      )
    );
  });

  it('takes every conflicting value from ORIS at once', async () => {
    api.post.mockResolvedValue({ data: preview() });
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: S.Preview }));
    fireEvent.click(
      await screen.findByRole('button', { name: S.Conflicts.TakeAll })
    );
    await waitFor(() =>
      expect(api.post).toHaveBeenLastCalledWith(
        '/rest/v1/external-sync/events/race/preview',
        {
          provider: 'ORIS',
          mode: 'FULL',
          resolutions: [
            {
              entity: 'EVENT',
              externalId: '2077',
              field: 'name',
              choose: 'INCOMING',
            },
            {
              entity: 'COMPETITOR',
              externalId: '2',
              field: 'card',
              choose: 'INCOMING',
            },
          ],
        }
      )
    );
    expect(await screen.findByText(/Event · Name:/)).toBeInTheDocument();
  });

  it('applies the confirmed plan hash and refreshes the history', async () => {
    api.post.mockImplementation(async (url: string) =>
      url.endsWith('/apply')
        ? {
            data: {
              runId: 'run-1',
              summary: {
                ...summary,
                blocked: 1,
                eventUpdated: 1,
                classCreate: 1,
                classUpdate: 1,
                classConflict: 0,
              },
              touchedCompetitorIds: [1],
            },
          }
        : { data: preview() }
    );
    renderTab();
    fireEvent.click(modeRadio(S.Mode.FULL));
    fireEvent.click(screen.getByRole('button', { name: S.Preview }));
    fireEvent.click(await screen.findByRole('button', { name: S.Apply }));
    expect(
      await screen.findByText(/2 records with a conflict stay unchanged/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: S.Confirm }));

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        '/rest/v1/external-sync/events/race/apply',
        {
          provider: 'ORIS',
          mode: 'FULL',
          resolutions: [],
          planHash: 'a'.repeat(64),
        }
      )
    );
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: S.Applied, variant: 'success' })
      )
    );
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    expect(
      screen.queryByRole('heading', { name: S.Conflicts.Title })
    ).not.toBeInTheDocument();
  });

  it('shows the reason and reloads the preview when apply is refused', async () => {
    api.post.mockImplementation(async (url: string) => {
      if (url.endsWith('/apply')) {
        throw new Error(
          'The provider data or local data changed since the preview.'
        );
      }
      return { data: preview() };
    });
    renderTab();
    fireEvent.click(modeRadio(S.Mode.FULL));
    fireEvent.click(screen.getByRole('button', { name: S.Preview }));
    fireEvent.click(await screen.findByRole('button', { name: S.Apply }));
    fireEvent.click(await screen.findByRole('button', { name: S.Confirm }));

    expect(await screen.findByText(S.ApplyFailed)).toBeInTheDocument();
    await waitFor(() =>
      expect(
        api.post.mock.calls.filter(([url]) => String(url).endsWith('/preview'))
      ).toHaveLength(2)
    );
    expect(toast).not.toHaveBeenCalled();
  });

  it('drops the preview and decisions when the mode changes', async () => {
    api.post.mockResolvedValue({ data: preview() });
    renderTab();
    fireEvent.click(modeRadio(S.Mode.FULL));
    fireEvent.click(screen.getByRole('button', { name: S.Preview }));
    expect(
      await screen.findByRole('heading', { name: S.Conflicts.Title })
    ).toBeInTheDocument();
    fireEvent.click(modeRadio(S.Mode.CREATE_ONLY));
    expect(
      screen.queryByRole('heading', { name: S.Conflicts.Title })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: S.Apply })).toBeNull();
  });

  it('lists applied runs', async () => {
    api.get.mockResolvedValue({
      data: [
        {
          id: 'run-1',
          provider: 'ORIS',
          mode: 'CREATE_ONLY',
          status: 'APPLIED',
          summary: {
            classCreate: 3,
            create: 12,
            update: 0,
            archive: 0,
            conflict: 0,
          },
          requestedById: 7,
          startedAt: '2026-12-14T10:00:00.000Z',
          finishedAt: '2026-12-14T10:00:01.000Z',
        },
      ],
    });
    renderTab();
    expect(
      await screen.findByText(
        'Classes +3/~0 · competitors: 12 created, 0 updated, 0 cancelled, 0 conflicts'
      )
    ).toBeInTheDocument();
    expect(screen.getByText(/· New entries only/)).toBeInTheDocument();
  });
});
