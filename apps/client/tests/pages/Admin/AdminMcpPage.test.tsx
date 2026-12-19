import { mcpLimitsSchema, mcpRetentionSchema } from '@repo/shared';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AdminMcpPage } from '@/pages/Admin/AdminMcpPage';

vi.mock('react-i18next', async () => {
  const { translate } = await import('../Organizer/i18n-mock');
  return { useTranslation: () => ({ t: translate, i18n: { language: 'en' } }) };
});
vi.mock('@/templates', () => ({
  AdminPageLayout: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}));

const mutate = vi.hoisted(() => ({ tool: vi.fn(), settings: vi.fn() }));
const overview = {
  settings: {
    enabled: true,
    readOnly: false,
    writesEnabled: true,
    registrationEnabled: true,
    organizerWritesEnabled: true,
    analyticsEnabled: true,
    limits: mcpLimitsSchema.parse({}),
    retention: mcpRetentionSchema.parse({}),
  },
  features: {},
  activeGrants: 4,
  activeClients: 2,
  last24h: { success: 9, denied: 1 },
  outcomes: {},
  series: [{ day: '2026-12-18', calls: 10, units: 30, estTokens: 4000 }],
  tools: [],
  topUsers: [],
  topClients: [],
  estimateNotice: '',
};
const idle = { isPending: false };
vi.mock('@/pages/Admin/admin-mcp.hooks', () => ({
  useMcpOverviewQuery: () => ({
    data: overview,
    isLoading: false,
    error: null,
  }),
  useMcpUsersQuery: () => ({
    data: { total: 0, items: [] },
    isLoading: false,
    error: null,
  }),
  useMcpClientsQuery: () => ({ data: [], isLoading: false, error: null }),
  useMcpToolsQuery: () => ({
    data: [
      {
        name: 'submit_entry_order',
        title: 'Submit entry',
        risk: 'R4',
        category: 'write',
        scopes: ['entries:write'],
        feature: 'registration',
        defaultWeight: 10,
        enabled: true,
        weight: null,
        perMinuteLimit: null,
        calls30d: 3,
        units30d: 30,
        errorRate30d: 0,
        avgDurationMs: 120,
      },
    ],
    isLoading: false,
    error: null,
  }),
  useMcpUserUpdate: () => ({ ...idle, mutate: vi.fn() }),
  useMcpUserRevokeGrants: () => ({ ...idle, mutateAsync: vi.fn() }),
  useMcpGrantRevoke: () => ({ ...idle, mutateAsync: vi.fn() }),
  useMcpClientUpdate: () => ({ ...idle, mutate: vi.fn() }),
  useMcpToolUpdate: () => ({ ...idle, mutate: mutate.tool }),
  useMcpSettingsUpdate: () => ({ ...idle, mutate: mutate.settings }),
}));

function openTab(name: string) {
  const tab = screen.getByRole('tab', { name });
  fireEvent.mouseDown(tab, { button: 0 });
  fireEvent.click(tab);
}

beforeEach(() => {
  mutate.tool.mockClear();
  mutate.settings.mockClear();
});

describe('AdminMcpPage', () => {
  it('shows headline numbers on the overview', () => {
    render(<AdminMcpPage />);
    expect(
      screen.getByText('Connector.Admin.ActiveGrants').nextSibling
    ).toHaveTextContent('4');
    expect(
      screen.getByText('Connector.Admin.Last24h').nextSibling
    ).toHaveTextContent('10');
  });

  it('disables a tool', () => {
    render(<AdminMcpPage />);
    openTab('Connector.Admin.Tabs.Tools');
    const row = screen.getByText('submit_entry_order').closest('tr')!;
    fireEvent.click(within(row).getByRole('switch'));
    expect(mutate.tool).toHaveBeenCalledWith(
      { name: 'submit_entry_order', body: { enabled: false } },
      expect.anything()
    );
  });

  it('turns the kill switch off and rejects out-of-range limits', () => {
    render(<AdminMcpPage />);
    openTab('Connector.Admin.Tabs.Settings');
    fireEvent.click(
      screen.getByRole('switch', {
        name: 'Connector.Admin.Flags.enabled.Label',
      })
    );
    expect(mutate.settings).toHaveBeenCalledWith(
      { enabled: false },
      expect.anything()
    );
    fireEvent.change(
      screen.getByLabelText('Connector.Admin.Limits.concurrencyPerUser'),
      {
        target: { value: '500' },
      }
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Connector.Admin.Save' })
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Connector.Admin.InvalidLimits'
    );
    expect(mutate.settings).toHaveBeenCalledTimes(1);
  });
});
