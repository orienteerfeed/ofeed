import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import '../utils/account-i18n';

vi.mock('@/providers', () => ({
  AppProviders: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('../../src/pages', () => ({
  NotAuthorizedPage: ({ area }: { area?: string }) => <p>forbidden:{area}</p>,
  NotFoundPage: () => <p>not-found</p>,
}));
vi.mock('@/providers/apolloClient', () => ({ apolloClient: {} }));
vi.mock('@/stores/auth/session', () => ({ getSession: async () => null }));

const { Route } = await import('../../src/routes/__root');
const { ForbiddenError } = await import('../../src/lib/guards');

type ErrorComponent = (props: { error: unknown }) => ReactNode;
const ErrorView = Route.options.errorComponent as unknown as ErrorComponent;
const NotFound = Route.options.notFoundComponent as unknown as () => ReactNode;

describe('root route', () => {
  it('passes the forbidden area to the 403 page', () => {
    render(<>{ErrorView({ error: new ForbiddenError('x', 'event') })}</>);
    expect(screen.getByText('forbidden:event')).toBeInTheDocument();
  });

  it('defaults generic 403 errors to the admin area', () => {
    render(<>{ErrorView({ error: { status: 403 } })}</>);
    expect(screen.getByText('forbidden:admin')).toBeInTheDocument();
  });

  it('shows a translated generic fallback for other errors', () => {
    render(<>{ErrorView({ error: new Error('kaput') })}</>);
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong');
    expect(screen.getByText('Error: kaput')).toBeInTheDocument();
  });

  it('renders the not-found page', () => {
    render(<>{NotFound()}</>);
    expect(screen.getByText('not-found')).toBeInTheDocument();
  });
});
