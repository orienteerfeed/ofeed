import { useQueryClient } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { useTheme } from 'next-themes';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/providers/ApolloProvider', () => ({
  ApolloProvider: ({ children }: { children: ReactNode }) => (
    <div data-testid="apollo">{children}</div>
  ),
}));
vi.mock('@tanstack/react-query-devtools', () => ({
  ReactQueryDevtools: () => <div data-testid="query-devtools" />,
}));

import { AppProviders, ThemeProvider, Toaster } from '@/providers';

function ThemeProbe() {
  const { theme } = useTheme();
  return <span>theme:{theme}</span>;
}

function Probe() {
  const client = useQueryClient();
  const { theme } = useTheme();
  return (
    <span>
      query:{client ? 'yes' : 'no'} theme:{theme}
    </span>
  );
}

describe('AppProviders', () => {
  it('provides React Query, Apollo and theme contexts plus a toaster', () => {
    render(
      <AppProviders>
        <Probe />
      </AppProviders>
    );
    expect(screen.getByTestId('apollo')).toBeInTheDocument();
    expect(screen.getByText('query:yes theme:system')).toBeInTheDocument();
    expect(screen.getByRole('region')).toBeInTheDocument();
    expect(screen.getByTestId('query-devtools')).toBeInTheDocument();
  });
});

describe('ThemeProvider', () => {
  it('passes props to next-themes', () => {
    render(
      <ThemeProvider defaultTheme="dark" enableSystem={false}>
        <ThemeProbe />
      </ThemeProvider>
    );
    expect(screen.getByText(/theme:dark/)).toBeInTheDocument();
  });
});

describe('Toaster', () => {
  it('renders the notification region', () => {
    render(<Toaster className="extra" position="top-center" />);
    expect(screen.getByRole('region')).toBeInTheDocument();
  });
});
