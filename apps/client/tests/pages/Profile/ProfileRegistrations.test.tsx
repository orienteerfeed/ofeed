import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  ProfileRegistrations,
  VerifiedIdentityBadge,
} from '@/pages/Profile/ProfileRegistrations';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { resolvedLanguage: 'en' },
  }),
}));

describe('profile registrations', () => {
  it('lists registrations for different sports without editing controls', () => {
    render(
      <>
        <VerifiedIdentityBadge />
        <ProfileRegistrations
          data={{
            orisLinked: true,
            registrations: [
              {
                sport: 'OB',
                registration: 'ABC1234',
                year: 2026,
                syncedAt: '2026-11-25T12:00:00Z',
              },
              {
                sport: 'MTBO',
                registration: 'XYZ1234',
                year: 2026,
                syncedAt: '2026-11-25T12:00:00Z',
              },
            ],
          }}
          loading={false}
          failed={false}
          retry={vi.fn()}
        />
      </>
    );
    expect(
      screen.getByText('Pages.Profile.Registrations.VerifiedIdentity')
    ).toBeVisible();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('ABC1234')).toBeVisible();
    expect(screen.getByText('XYZ1234')).toBeVisible();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('distinguishes unlinked and empty accounts and offers a retry for a query error', () => {
    const retry = vi.fn();
    const { rerender } = render(
      <ProfileRegistrations
        data={{ orisLinked: false, registrations: [] }}
        loading={false}
        failed={false}
        retry={retry}
      />
    );
    expect(
      screen.getByText('Pages.Profile.Registrations.LinkOris')
    ).toBeVisible();
    rerender(
      <ProfileRegistrations
        data={{ orisLinked: true, registrations: [] }}
        loading={false}
        failed={false}
        retry={retry}
      />
    );
    expect(screen.getByText('Pages.Profile.Registrations.Empty')).toBeVisible();
    rerender(
      <ProfileRegistrations
        data={undefined}
        loading={false}
        failed
        retry={retry}
      />
    );
    expect(screen.getByRole('alert')).toBeVisible();
    fireEvent.click(
      screen.getByRole('button', { name: 'Notifications.Retry' })
    );
    expect(retry).toHaveBeenCalledOnce();
  });
});
