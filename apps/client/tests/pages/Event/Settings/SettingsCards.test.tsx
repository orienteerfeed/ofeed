import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TFunction } from 'i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  mutate: vi.fn(),
  loading: false,
  options: undefined as
    | undefined
    | {
        update: (cache: unknown, result: { data?: unknown }) => void;
      },
}));

vi.mock('@/utils', () => ({ toast: mocks.toast }));
vi.mock('@apollo/client/react', () => ({
  useMutation: (_doc: unknown, options: typeof mocks.options) => {
    mocks.options = options;
    return [mocks.mutate, { loading: mocks.loading }];
  },
}));

import { EventVisibilityCard } from '@/pages/Event/Settings/EventVisibilityCard';
import { TroubleShootingCard } from '@/pages/Event/Settings/TroubleShootingCard';

const t = ((key: string) => key) as unknown as TFunction;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loading = false;
});

describe('TroubleShootingCard', () => {
  it('renders the help links with accessible names', () => {
    render(
      <TroubleShootingCard
        t={t}
        discordUrl="https://discord.example/invite"
        githubIssuesUrl="https://github.example/issues"
        docsUrl="https://docs.example/start"
      />
    );

    expect(
      screen.getByRole('link', { name: 'Pages.Event.TroublesShooting.Docs' })
    ).toHaveAttribute('href', 'https://docs.example/start');
    expect(
      screen.getByRole('link', { name: 'Pages.Event.TroublesShooting.Discord' })
    ).toHaveAttribute('href', 'https://discord.example/invite');
    expect(
      screen.getByRole('link', {
        name: 'Pages.Event.TroublesShooting.GitHubIssues',
      })
    ).toHaveAttribute('href', 'https://github.example/issues');
  });

  it('prefers explicit title and description', () => {
    render(
      <TroubleShootingCard t={t} title="Need help" description="Ask us" />
    );

    expect(screen.getByText('Need help')).toBeInTheDocument();
    expect(screen.getByText('Ask us')).toBeInTheDocument();
  });
});

describe('EventVisibilityCard', () => {
  it('shows the published state as text, not colour only', () => {
    render(<EventVisibilityCard t={t} eventId="race" isPublished />);

    expect(
      screen.getByText('Pages.Event.PublishingStatus.Card.Published')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('switch', {
        name: 'Pages.Event.PublishingStatus.Card.ActionTitle',
      })
    ).toBeChecked();
  });

  it('publishes the event and refreshes the parent', async () => {
    const onUpdated = vi.fn();
    mocks.mutate.mockResolvedValue({
      data: {
        updateEventPublishingStatus: { event: { id: 'race', published: true } },
      },
    });
    render(
      <EventVisibilityCard
        t={t}
        eventId="race"
        isPublished={false}
        onUpdated={onUpdated}
      />
    );

    expect(
      screen.getByText('Pages.Event.PublishingStatus.Card.Unpublished')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch'));

    await waitFor(() => expect(onUpdated).toHaveBeenCalled());
    expect(mocks.mutate).toHaveBeenCalledWith({
      variables: { eventId: 'race', published: true },
    });
    expect(
      screen.getByText('Pages.Event.PublishingStatus.Card.Published')
    ).toBeInTheDocument();
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'default' })
    );
  });

  it('reports a failure when the response has no status', async () => {
    mocks.mutate.mockResolvedValue({ data: null });
    render(<EventVisibilityCard t={t} eventId="race" isPublished />);

    fireEvent.click(screen.getByRole('switch'));

    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Pages.Event.PublishingStatus.Toast.UpdateFail',
        })
      )
    );
  });

  it('reports a failure when the mutation throws', async () => {
    mocks.mutate.mockRejectedValue(new Error('offline'));
    render(<EventVisibilityCard t={t} eventId="race" isPublished />);

    fireEvent.click(screen.getByRole('switch'));

    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'offline', variant: 'error' })
      )
    );
  });

  it('writes the new status into the Apollo cache', () => {
    render(<EventVisibilityCard t={t} eventId="race" isPublished />);
    const cache = {
      identify: vi.fn(() => 'Event:race'),
      modify: vi.fn(),
    };

    mocks.options?.update(cache, {
      data: {
        updateEventPublishingStatus: {
          event: { id: 'race', published: false },
        },
      },
    });

    expect(cache.modify).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'Event:race' })
    );
    const call = cache.modify.mock.calls[0] as unknown as [
      { fields: { published: () => boolean } },
    ];
    expect(call[0].fields.published()).toBe(false);

    cache.modify.mockClear();
    mocks.options?.update(cache, { data: undefined });
    cache.identify.mockReturnValueOnce(undefined as unknown as string);
    mocks.options?.update(cache, {
      data: {
        updateEventPublishingStatus: { event: { id: 'race', published: true } },
      },
    });
    expect(cache.modify).not.toHaveBeenCalled();
  });

  it('disables the switch while saving', () => {
    mocks.loading = true;
    render(<EventVisibilityCard t={t} eventId="race" isPublished />);

    expect(screen.getByRole('switch')).toBeDisabled();
  });
});
