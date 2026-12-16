import { fireEvent, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import '../../utils/account-i18n';
import { renderWithRouter } from '../../utils/router';

const history = vi.hoisted(() => ({ back: vi.fn() }));
vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useRouter: () => ({ history }),
}));
vi.mock('@/templates/MainPageLayout', () => ({
  MainPageLayout: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}));

const { NotFoundPage } = await import('@/pages/NotFound/NotFoundPage');
const { NotAuthorizedPage } =
  await import('@/pages/NotAuthorized/NotAuthorizedPage');

describe('NotFoundPage', () => {
  it('shows the control flag, translated copy and both actions', async () => {
    await renderWithRouter(<NotFoundPage />, { initialPath: '/about' });
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'This control is not on the map',
      })
    ).toBeVisible();
    expect(screen.getByText('404')).toBeVisible();
    expect(screen.getByTestId('control-flag')).toBeInTheDocument();
    expect(screen.queryByTestId('out-of-bounds-stripes')).toBeNull();
    expect(screen.getByRole('button', { name: 'Back' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute(
      'href',
      '/'
    );
  });

  it('goes back in history', async () => {
    await renderWithRouter(<NotFoundPage />, { initialPath: '/about' });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(history.back).toHaveBeenCalledOnce();
  });
});

describe('NotAuthorizedPage', () => {
  it('defaults to the out-of-bounds variant with purple stripes', async () => {
    await renderWithRouter(<NotAuthorizedPage />, { initialPath: '/admin' });
    expect(
      screen.getByRole('heading', { level: 1, name: 'Out-of-bounds area' })
    ).toBeVisible();
    expect(screen.getByText('403')).toBeVisible();
    expect(screen.getByTestId('out-of-bounds-stripes')).toBeInTheDocument();
    expect(screen.queryByTestId('control-flag')).toBeNull();
  });

  it('shows the event-area variant with the control flag', async () => {
    await renderWithRouter(<NotAuthorizedPage area="event" />, {
      initialPath: '/events/e1/manage/settings',
    });
    expect(
      screen.getByRole('heading', { level: 1, name: 'Embargoed area' })
    ).toBeVisible();
    expect(screen.getByText(/Only the event organisers/)).toBeVisible();
    expect(screen.getByTestId('control-flag')).toBeInTheDocument();
    expect(screen.queryByTestId('out-of-bounds-stripes')).toBeNull();
  });
});
