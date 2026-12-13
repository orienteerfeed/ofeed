import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../utils/account-i18n';
import { renderWithRouter } from '../../utils/router';
import type { AttachmentItem } from '@/lib/feedback/attachments';

vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => mobile.value }));
const mobile = vi.hoisted(() => ({ value: false }));
vi.mock('@/components/organisms/FeedbackForm', () => ({
  FeedbackForm: (props: {
    variant: string;
    route: string;
    initialType?: string;
    onClose?: () => void;
  }) => (
    <div data-testid="form">
      {props.variant}|{props.route}|{props.initialType}
      <button type="button" onClick={props.onClose}>
        close-form
      </button>
    </div>
  ),
}));
vi.mock('@/templates/MainPageLayout', () => ({
  MainPageLayout: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));

const { AttachmentList } =
  await import('@/components/molecules/AttachmentList');
const { TurnstileField } =
  await import('@/components/molecules/TurnstileField');
const { ReportTrigger } = await import('@/components/molecules/ReportTrigger');
const { ReportDialogHost } =
  await import('@/components/organisms/ReportDialogHost');
const { ReportPage } = await import('@/pages/Report/ReportPage');
const { useReportDialogStore } = await import('@/stores/report-dialog-store');

const reset = () =>
  useReportDialogStore.setState({
    isOpen: false,
    route: 'home',
    type: 'bug',
    hostMounted: false,
  });
beforeEach(() => {
  reset();
  mobile.value = false;
});
afterEach(reset);

describe('report dialog store', () => {
  it('opens with a route and type, then closes', () => {
    const { open, close } = useReportDialogStore.getState();
    open({ route: 'events' });
    expect(useReportDialogStore.getState()).toMatchObject({
      isOpen: true,
      route: 'events',
      type: 'bug',
    });
    open({ route: 'other', type: 'feature' });
    expect(useReportDialogStore.getState().type).toBe('feature');
    close();
    expect(useReportDialogStore.getState().isOpen).toBe(false);
  });
});

describe('AttachmentList', () => {
  const items: AttachmentItem[] = [
    {
      id: '1',
      file: new File(['x'], 'a.png', { type: 'image/png' }),
      error: null,
    },
    {
      id: '2',
      file: new File(['x'], 'b.pdf', { type: 'application/pdf' }),
      error: 'type',
    },
    {
      id: '3',
      file: new File(['x'], 'c.png', { type: 'image/png' }),
      error: 'size',
    },
  ];

  it('renders nothing when empty', () => {
    const { container } = render(
      <AttachmentList items={[]} onRemove={vi.fn()} />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('shows names, sizes, per-file errors and removes by id', () => {
    const onRemove = vi.fn();
    render(<AttachmentList items={items} onRemove={onRemove} />);
    expect(screen.getAllByTestId('attachment-item')).toHaveLength(3);
    expect(screen.getByText('1 B')).toBeVisible();
    expect(screen.getByText('This file type is not allowed')).toBeVisible();
    expect(screen.getByText('The file is larger than 8 MB')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Remove b.pdf' }));
    expect(onRemove).toHaveBeenCalledWith('2');
  });
});

describe('TurnstileField', () => {
  const base = {
    containerRef: vi.fn(),
    mailtoHref: null,
    issuesHref: 'https://gh/issues',
  };

  it.each([
    ['loading', 'Loading spam protection'],
    ['ready', 'Complete the spam check'],
    ['verified', 'Verified'],
  ] as const)('shows the %s state', (status, text) => {
    render(<TurnstileField {...base} status={status} />);
    expect(screen.getByRole('status')).toHaveTextContent(text);
    expect(screen.queryByTestId('turnstile-fallback')).toBeNull();
  });

  it('explains an unconfigured check and links to GitHub without a mailbox', () => {
    render(<TurnstileField {...base} status="unconfigured" />);
    expect(screen.getByTestId('turnstile-fallback')).toHaveTextContent(
      'not fully set up'
    );
    expect(
      screen.getByRole('link', { name: 'Open an issue on GitHub' })
    ).toHaveAttribute('href', 'https://gh/issues');
  });

  it('offers a mailto link when the check failed to load', () => {
    render(
      <TurnstileField
        {...base}
        status="failed"
        mailtoHref="mailto:help@example.test?subject=x"
      />
    );
    expect(screen.getByTestId('turnstile-fallback')).toHaveTextContent(
      'probably blocked'
    );
    expect(
      screen.getByRole('link', { name: 'Write to us by e-mail' })
    ).toHaveAttribute('href', 'mailto:help@example.test?subject=x');
  });
});

describe('ReportTrigger', () => {
  it('opens the dialog when a host is mounted and keeps the route', async () => {
    useReportDialogStore.setState({ hostMounted: true });
    const onOpen = vi.fn();
    await renderWithRouter(
      <ReportTrigger type="feature" onOpen={onOpen}>
        Report
      </ReportTrigger>,
      { initialPath: '/about' }
    );
    const link = screen.getByRole('link', { name: 'Report' });
    expect(link).toHaveAttribute('href', '/report?from=about&type=feature');
    fireEvent.click(link);
    expect(useReportDialogStore.getState()).toMatchObject({
      isOpen: true,
      route: 'about',
      type: 'feature',
    });
    expect(onOpen).toHaveBeenCalled();
  });

  it('puts only a screen label into links and dialog context on token routes', async () => {
    useReportDialogStore.setState({ hostMounted: true });
    await renderWithRouter(<ReportTrigger>Report</ReportTrigger>, {
      initialPath: '/auth/reset-password/synthetic-value',
    });
    const link = screen.getByRole('link', { name: 'Report' });
    expect(link).toHaveAttribute('href', '/report?from=auth&type=bug');
    expect(link).toHaveAttribute('referrerpolicy', 'no-referrer');
    fireEvent.click(link);
    expect(useReportDialogStore.getState().route).toBe('auth');
  });

  it('falls back to the /report link without a host or with a modifier key', async () => {
    await renderWithRouter(
      <ReportTrigger variant="outline" size="lg" className="x">
        Report
      </ReportTrigger>,
      { initialPath: '/about' }
    );
    fireEvent.click(screen.getByRole('link', { name: 'Report' }));
    expect(useReportDialogStore.getState().isOpen).toBe(false);

    useReportDialogStore.setState({ hostMounted: true });
    fireEvent.click(screen.getByRole('link', { name: 'Report' }), {
      ctrlKey: true,
    });
    expect(useReportDialogStore.getState().isOpen).toBe(false);
  });
});

describe('ReportDialogHost', () => {
  it('registers itself as host and renders nothing while closed', () => {
    const view = render(<ReportDialogHost />);
    expect(useReportDialogStore.getState().hostMounted).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    view.unmount();
    expect(useReportDialogStore.getState().hostMounted).toBe(false);
  });

  it('shows a dialog on desktop with the route and type', () => {
    render(<ReportDialogHost />);
    useReportDialogStore.getState().open({ route: 'events', type: 'contact' });
    return screen.findByRole('dialog').then(dialog => {
      expect(dialog).toHaveTextContent('Report a bug or write to us');
      expect(screen.getByTestId('form')).toHaveTextContent(
        'dialog|events|contact'
      );
      fireEvent.click(screen.getByText('close-form'));
      expect(useReportDialogStore.getState().isOpen).toBe(false);
    });
  });

  it('shows a bottom sheet on mobile', async () => {
    mobile.value = true;
    render(<ReportDialogHost />);
    useReportDialogStore.getState().open({ route: 'home', type: 'bug' });
    await screen.findByRole('dialog');
    expect(screen.getByTestId('form')).toHaveTextContent('sheet|home|bug');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await vi.waitFor(() =>
      expect(useReportDialogStore.getState().isOpen).toBe(false)
    );
  });
});

describe('ReportPage', () => {
  it('renders the page copy and the form with the origin route', async () => {
    await renderWithRouter(<ReportPage from="events" type="feature" />, {
      initialPath: '/report',
    });
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Report a bug or write to us',
      })
    ).toBeVisible();
    expect(screen.getByTestId('form')).toHaveTextContent('page|events|feature');
    expect(screen.getByRole('link', { name: /Roadmap/ })).toHaveAttribute(
      'href',
      '/roadmap'
    );
    expect(screen.getByRole('link', { name: /Documentation/ })).toHaveAttribute(
      'target',
      '_blank'
    );
    expect(screen.getByText('Privacy')).toBeVisible();
  });

  it('defaults the screen label to report', async () => {
    await renderWithRouter(<ReportPage />, { initialPath: '/report' });
    expect(screen.getByTestId('form')).toHaveTextContent('page|report|');
  });
});
