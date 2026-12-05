import { act, render, screen } from '@testing-library/react';
import { ThemeProvider } from 'next-themes';
import { toast } from 'sonner';
import { afterEach, describe, expect, it } from 'vitest';
import { Toaster } from '@/components/ui/sonner';

afterEach(() => {
  act(() => {
    toast.dismiss();
  });
});

describe('Toaster', () => {
  it.each(['light', 'dark', 'purple'])(
    'renders toasts with the %s theme',
    async theme => {
      render(
        <ThemeProvider forcedTheme={theme} attribute="class">
          <Toaster />
        </ThemeProvider>
      );
      act(() => {
        toast('Saved', { description: 'All changes stored' });
      });
      expect(await screen.findByText('Saved')).toBeInTheDocument();
      expect(screen.getByText('All changes stored')).toBeInTheDocument();
    }
  );

  it('falls back to the system theme without a theme provider', async () => {
    render(<Toaster />);
    act(() => {
      toast.error('Failed');
    });
    expect(await screen.findByText('Failed')).toBeInTheDocument();
  });
});
