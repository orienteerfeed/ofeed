import { act, fireEvent, render, screen } from '@testing-library/react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

const viewport = vi.hoisted(() => ({ mobile: false }));
vi.mock('@/hooks/use-mobile', () => ({
  useIsMobile: () => viewport.mobile,
}));

type SidebarModule = typeof import('@/components/ui/sidebar');

// The sidebar keeps its open state in a module-level variable, so each test
// loads a fresh module instance.
async function loadSidebar(): Promise<SidebarModule> {
  vi.resetModules();
  return import('@/components/ui/sidebar');
}

function clearSidebarCookie() {
  document.cookie = 'sidebar_state=; path=/; max-age=0';
}

beforeAll(async () => {
  // Warm the transform cache so per-test fresh imports stay fast.
  await import('@/components/ui/sidebar');
}, 60_000);

beforeEach(() => {
  viewport.mobile = false;
  localStorage.clear();
  clearSidebarCookie();
});

afterEach(() => {
  clearSidebarCookie();
});

function renderLayout(
  ui: SidebarModule,
  providerProps: {
    defaultOpen?: boolean;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
  } = {},
  sidebarProps: {
    collapsible?: 'offcanvas' | 'icon' | 'none';
    variant?: 'sidebar' | 'floating' | 'inset';
    side?: 'left' | 'right';
  } = {}
) {
  const {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupAction,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarInput,
    SidebarInset,
    SidebarMenu,
    SidebarMenuAction,
    SidebarMenuBadge,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarMenuSkeleton,
    SidebarMenuSub,
    SidebarMenuSubButton,
    SidebarMenuSubItem,
    SidebarProvider,
    SidebarRail,
    SidebarSeparator,
    SidebarTrigger,
  } = ui;

  return render(
    <SidebarProvider {...providerProps}>
      <Sidebar {...sidebarProps}>
        <SidebarHeader>
          <SidebarInput aria-label="Search" />
        </SidebarHeader>
        <SidebarSeparator />
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Events</SidebarGroupLabel>
            <SidebarGroupLabel asChild>
              <h2>Admin</h2>
            </SidebarGroupLabel>
            <SidebarGroupAction aria-label="Add event" />
            <SidebarGroupAction asChild>
              <a href="/new">New</a>
            </SidebarGroupAction>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton isActive tooltip="Dashboard">
                    Dashboard
                  </SidebarMenuButton>
                  <SidebarMenuAction showOnHover aria-label="More" />
                  <SidebarMenuAction asChild>
                    <a href="/more">Menu link</a>
                  </SidebarMenuAction>
                  <SidebarMenuBadge>3</SidebarMenuBadge>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    tooltip={{ children: 'Settings tip' }}
                    variant="outline"
                    size="lg"
                  >
                    Settings
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton asChild>
                    <a href="/plain">Plain</a>
                  </SidebarMenuButton>
                  <SidebarMenuSub>
                    <SidebarMenuSubItem>
                      <SidebarMenuSubButton href="/sub" isActive>
                        Sub page
                      </SidebarMenuSubButton>
                    </SidebarMenuSubItem>
                    <SidebarMenuSubItem>
                      <SidebarMenuSubButton asChild size="sm">
                        <a href="/small">Small</a>
                      </SidebarMenuSubButton>
                    </SidebarMenuSubItem>
                  </SidebarMenuSub>
                </SidebarMenuItem>
                <SidebarMenuSkeleton showIcon data-testid="skeleton" />
                <SidebarMenuSkeleton />
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>Footer</SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset>
        <SidebarTrigger />
        <p>Main content</p>
      </SidebarInset>
    </SidebarProvider>
  );
}

/** The header trigger; the rail shares its accessible name but has a title. */
function trigger(): HTMLElement {
  const button = screen
    .getAllByRole('button', { name: 'Components.Sidebar.Toggle' })
    .find(element => !element.hasAttribute('title'));
  if (!button) throw new Error('Sidebar trigger not found');
  return button;
}

function sidebarState(): string | null {
  return (
    document
      .querySelector('[data-state][data-variant]')
      ?.getAttribute('data-state') ?? null
  );
}

describe('Sidebar', () => {
  it('renders the composed navigation expanded by default', async () => {
    const ui = await loadSidebar();
    renderLayout(ui, {}, { variant: 'floating', side: 'right' });

    expect(sidebarState()).toBe('expanded');
    expect(screen.getByRole('textbox', { name: 'Search' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dashboard' })).toHaveAttribute(
      'data-active',
      'true'
    );
    expect(screen.getByRole('link', { name: 'Sub page' })).toHaveAttribute(
      'href',
      '/sub'
    );
    expect(screen.getByRole('heading', { name: 'Admin' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent('Main content');
    expect(screen.getByTestId('skeleton')).toBeInTheDocument();
  });

  it('toggles from the trigger and rail and persists the choice', async () => {
    const ui = await loadSidebar();
    renderLayout(ui, {}, { variant: 'inset' });

    fireEvent.click(trigger());
    expect(sidebarState()).toBe('collapsed');
    expect(localStorage.getItem('sidebar_state')).toBe('false');
    expect(document.cookie).toContain('sidebar_state=false');

    fireEvent.click(screen.getByTitle('Components.Sidebar.Toggle'));
    expect(sidebarState()).toBe('expanded');
    expect(localStorage.getItem('sidebar_state')).toBe('true');
  });

  it('toggles with the Ctrl/Cmd+B shortcut only', async () => {
    const ui = await loadSidebar();
    renderLayout(ui, {}, { collapsible: 'icon' });

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b' }));
    });
    expect(sidebarState()).toBe('expanded');

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'b', ctrlKey: true })
      );
    });
    expect(sidebarState()).toBe('collapsed');

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'b', metaKey: true })
      );
    });
    expect(sidebarState()).toBe('expanded');
  });

  it('shows menu tooltips only while collapsed', async () => {
    const ui = await loadSidebar();
    renderLayout(ui, { defaultOpen: false });
    expect(sidebarState()).toBe('collapsed');
    fireEvent.focus(screen.getByRole('button', { name: 'Dashboard' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Dashboard');
  });

  it('restores the state from localStorage before the cookie', async () => {
    localStorage.setItem('sidebar_state', 'false');
    document.cookie = 'sidebar_state=true; path=/';
    let ui = await loadSidebar();
    const first = renderLayout(ui);
    expect(sidebarState()).toBe('collapsed');
    first.unmount();

    localStorage.setItem('sidebar_state', 'true');
    ui = await loadSidebar();
    renderLayout(ui, { defaultOpen: false });
    expect(sidebarState()).toBe('expanded');
  });

  it('falls back to the cookie and keeps the value in memory', async () => {
    document.cookie = 'sidebar_state=false; path=/';
    const ui = await loadSidebar();
    const first = renderLayout(ui);
    expect(sidebarState()).toBe('collapsed');
    first.unmount();

    clearSidebarCookie();
    renderLayout(ui);
    expect(sidebarState()).toBe('collapsed');
  });

  it('reads an expanded cookie value', async () => {
    document.cookie = 'sidebar_state=true; path=/';
    const ui = await loadSidebar();
    renderLayout(ui, { defaultOpen: false });
    expect(sidebarState()).toBe('expanded');
  });

  it('delegates state to a controlled owner', async () => {
    const onOpenChange = vi.fn();
    const ui = await loadSidebar();
    renderLayout(ui, { open: true, onOpenChange });

    fireEvent.click(trigger());
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(sidebarState()).toBe('expanded');
  });

  it('renders a static column when not collapsible', async () => {
    const ui = await loadSidebar();
    renderLayout(ui, {}, { collapsible: 'none' });
    expect(sidebarState()).toBeNull();
    expect(screen.getByText('Footer')).toBeInTheDocument();
  });

  it('uses a sheet on mobile that the trigger opens', async () => {
    viewport.mobile = true;
    const ui = await loadSidebar();
    renderLayout(ui);

    expect(screen.queryByText('Footer')).not.toBeInTheDocument();
    fireEvent.click(trigger());
    expect(screen.getByRole('dialog', { name: 'Sidebar' })).toHaveTextContent(
      'Footer'
    );
  });

  it('requires a provider for useSidebar', async () => {
    const { useSidebar } = await loadSidebar();
    function Orphan() {
      useSidebar();
      return null;
    }
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Orphan />)).toThrow(
      'useSidebar must be used within a SidebarProvider.'
    );
    vi.mocked(console.error).mockRestore();
  });
});
