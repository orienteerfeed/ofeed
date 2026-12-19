import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  loadTurnstile: vi.fn(),
  theme: 'light',
}));
vi.mock('@/lib/feedback/turnstile', () => ({
  loadTurnstile: mocks.loadTurnstile,
}));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: mocks.theme }),
}));

const { useTurnstile } = await import('@/hooks/useTurnstile');

type Options = {
  sitekey: string;
  theme: string;
  language?: string;
  callback: (token: string) => void;
  'expired-callback': () => void;
  'timeout-callback': () => void;
  'error-callback': () => void;
};

const api = { render: vi.fn(), reset: vi.fn(), remove: vi.fn() };
let options: Options;
let latest: ReturnType<typeof useTurnstile>;

function Probe({ siteKey, language }: { siteKey: string; language?: string }) {
  latest = useTurnstile(siteKey, language);
  return (
    <div>
      <div ref={latest.containerRef} data-testid="host" />
      <output data-testid="status">{latest.status}</output>
      <output data-testid="token">{latest.token ?? ''}</output>
    </div>
  );
}

const status = () => screen.getByTestId('status').textContent;

beforeEach(() => {
  mocks.theme = 'light';
  api.render.mockReset().mockImplementation((_el, opts: Options) => {
    options = opts;
    return 'widget-1';
  });
  api.reset.mockReset();
  api.remove.mockReset();
  mocks.loadTurnstile.mockReset().mockResolvedValue(api);
});

describe('useTurnstile', () => {
  it('is unconfigured without a site key and never loads the script', () => {
    render(<Probe siteKey="" />);
    expect(status()).toBe('unconfigured');
    expect(mocks.loadTurnstile).not.toHaveBeenCalled();
  });

  it('renders the widget lazily and tracks the token lifecycle', async () => {
    mocks.theme = 'dark';
    render(<Probe siteKey="site" language="cs" />);
    expect(status()).toBe('loading');
    await vi.waitFor(() => expect(status()).toBe('ready'));
    expect(api.render).toHaveBeenCalledWith(
      screen.getByTestId('host'),
      expect.objectContaining({
        sitekey: 'site',
        theme: 'dark',
        language: 'cs',
      })
    );

    act(() => options.callback('tok-1'));
    expect(status()).toBe('verified');
    expect(screen.getByTestId('token')).toHaveTextContent('tok-1');

    act(() => options['expired-callback']());
    expect(status()).toBe('ready');
    expect(screen.getByTestId('token')).toHaveTextContent('');

    act(() => options.callback('tok-2'));
    act(() => options['timeout-callback']());
    expect(status()).toBe('ready');
  });

  it('reset clears the single-use token and resets the widget', async () => {
    render(<Probe siteKey="site" />);
    await vi.waitFor(() => expect(status()).toBe('ready'));
    act(() => options.callback('tok-1'));
    act(() => latest.reset());
    expect(api.reset).toHaveBeenCalledWith('widget-1');
    expect(screen.getByTestId('token')).toHaveTextContent('');
    expect(status()).toBe('ready');
  });

  it('reset before the widget exists only clears the token', () => {
    render(<Probe siteKey="" />);
    act(() => latest.reset());
    expect(api.reset).not.toHaveBeenCalled();
  });

  it('fails on a widget error', async () => {
    render(<Probe siteKey="site" />);
    await vi.waitFor(() => expect(status()).toBe('ready'));
    act(() => options['error-callback']());
    expect(status()).toBe('failed');
  });

  it('fails when the script cannot load', async () => {
    mocks.loadTurnstile.mockRejectedValue(new Error('blocked'));
    render(<Probe siteKey="site" />);
    await vi.waitFor(() => expect(status()).toBe('failed'));
  });

  it('removes the widget on unmount', async () => {
    const view = render(<Probe siteKey="site" />);
    await vi.waitFor(() => expect(status()).toBe('ready'));
    view.unmount();
    expect(api.remove).toHaveBeenCalledWith('widget-1');
  });

  it('keeps a verified status when a late render resolves', async () => {
    let resolve: (value: typeof api) => void = () => {};
    mocks.loadTurnstile.mockReturnValue(
      new Promise<typeof api>(r => {
        resolve = r;
      })
    );
    render(<Probe siteKey="site" />);
    await act(async () => resolve(api));
    expect(status()).toBe('ready');
  });
});
