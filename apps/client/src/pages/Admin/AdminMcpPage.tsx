import {
  mcpLimitsSchema,
  mcpLimitsUpdateSchema,
  mcpRetentionSchema,
  mcpRetentionUpdateSchema,
  type McpLimits,
  type McpRetention,
} from '@repo/shared';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { ConfirmDialog } from '@/components/molecules';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PATHNAMES } from '@/lib/paths/pathnames';
import { AdminPageLayout } from '@/templates';
import { toast } from '@/utils';

import {
  useMcpClientUpdate,
  useMcpClientsQuery,
  useMcpGrantRevoke,
  useMcpOverviewQuery,
  useMcpSettingsUpdate,
  useMcpToolUpdate,
  useMcpToolsQuery,
  useMcpUserRevokeGrants,
  useMcpUserUpdate,
  useMcpUsersQuery,
  type McpOverview,
} from './admin-mcp.hooks';

const nf = (value: number, locale: string) =>
  new Intl.NumberFormat(locale).format(value);
const pct = (value: number, locale: string) =>
  new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 1,
  }).format(value);

function useNotifyError() {
  const { t } = useTranslation();
  return (error: unknown) =>
    toast({
      title: t('Connector.Admin.ActionFailed'),
      ...(error instanceof Error ? { description: error.message } : {}),
      variant: 'error',
    });
}

function StatTile({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="rounded-xl border border-line bg-raised p-4">
      <p className="text-sm text-ink-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

/** Single series (calls per day): one hue, no legend, hover tooltip, table view below. */
function DailyCallsChart({ series }: { series: McpOverview['series'] }) {
  const { t, i18n } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(entries =>
      setWidth(entries[0]?.contentRect.width ?? 0)
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const day = (value: string) =>
    new Date(`${value}T00:00:00Z`).toLocaleDateString(i18n.language, {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });
  return (
    <div className="space-y-3">
      <div ref={ref} className="h-[260px] min-w-0" aria-hidden>
        {width > 0 && (
          <BarChart width={width} height={260} data={series} barCategoryGap={2}>
            <CartesianGrid vertical={false} className="stroke-border/60" />
            <XAxis
              dataKey="day"
              tickLine={false}
              axisLine={false}
              tickFormatter={day}
              minTickGap={16}
            />
            <YAxis
              allowDecimals={false}
              tickLine={false}
              axisLine={false}
              width={48}
            />
            <RechartsTooltip
              cursor={{ fill: 'var(--color-surface)' }}
              labelFormatter={label => day(String(label))}
              formatter={value => [
                nf(Number(value ?? 0), i18n.language),
                t('Connector.Admin.Calls'),
              ]}
            />
            <Bar
              dataKey="calls"
              fill="var(--color-chart-1)"
              radius={[4, 4, 0, 0]}
              maxBarSize={24}
            />
          </BarChart>
        )}
      </div>
      <details>
        <summary className="cursor-pointer text-sm text-ink-muted">
          {t('Connector.Admin.ShowTable')}
        </summary>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Connector.Admin.Day')}</TableHead>
              <TableHead className="text-right">
                {t('Connector.Admin.Calls')}
              </TableHead>
              <TableHead className="text-right">
                {t('Connector.Admin.Units')}
              </TableHead>
              <TableHead className="text-right">
                {t('Connector.Admin.EstTokens')}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {series.map(row => (
              <TableRow key={row.day}>
                <TableCell>{row.day}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {nf(row.calls, i18n.language)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {nf(row.units, i18n.language)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {nf(row.estTokens, i18n.language)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </details>
    </div>
  );
}

function OverviewTab() {
  const { t, i18n } = useTranslation();
  const [days, setDays] = useState(30);
  const { data, isLoading, error } = useMcpOverviewQuery(days);
  if (isLoading) return <p role="status">{t('Connector.Common.Loading')}</p>;
  if (error || !data)
    return <p role="alert">{t('Connector.Admin.LoadError')}</p>;
  const total = data.series.reduce(
    (sum, row) => ({
      calls: sum.calls + row.calls,
      units: sum.units + row.units,
      tokens: sum.tokens + row.estTokens,
    }),
    { calls: 0, units: 0, tokens: 0 }
  );
  const calls24h = Object.values(data.last24h).reduce((a, b) => a + b, 0);
  const failed24h = calls24h - (data.last24h['success'] ?? 0);
  return (
    <div className="space-y-6">
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label={t('Connector.Admin.Range')}
      >
        {[7, 30, 90].map(value => (
          <Button
            key={value}
            size="sm"
            variant={value === days ? 'default' : 'outline'}
            aria-pressed={value === days}
            onClick={() => setDays(value)}
          >
            {t('Connector.Admin.Days', { count: value })}
          </Button>
        ))}
        {!data.settings.enabled && (
          <Badge variant="secondary">{t('Connector.Admin.KillSwitchOn')}</Badge>
        )}
        {data.settings.readOnly && (
          <Badge variant="secondary">{t('Connector.Admin.ReadOnlyOn')}</Badge>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label={t('Connector.Admin.ActiveGrants')}
          value={nf(data.activeGrants, i18n.language)}
        />
        <StatTile
          label={t('Connector.Admin.ActiveClients')}
          value={nf(data.activeClients, i18n.language)}
        />
        <StatTile
          label={t('Connector.Admin.CallsInRange')}
          value={nf(total.calls, i18n.language)}
          hint={t('Connector.Admin.UnitsHint', {
            units: nf(total.units, i18n.language),
          })}
        />
        <StatTile
          label={t('Connector.Admin.Last24h')}
          value={nf(calls24h, i18n.language)}
          hint={t('Connector.Admin.FailedHint', { count: failed24h })}
        />
      </div>
      <Card className="rounded-xl border-line bg-raised">
        <CardHeader>
          <CardTitle>{t('Connector.Admin.DailyCalls')}</CardTitle>
          <CardDescription>
            {t('Connector.Admin.EstTokensTotal', {
              tokens: nf(total.tokens, i18n.language),
            })}{' '}
            {t('Connector.Admin.EstimateNotice')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.series.length ? (
            <DailyCallsChart series={data.series} />
          ) : (
            <p className="text-ink-muted">{t('Connector.Admin.NoUsage')}</p>
          )}
        </CardContent>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <RankTable
          title={t('Connector.Admin.TopUsers')}
          rows={data.topUsers.map(row => ({
            key: String(row.userId),
            name: row.name ?? `#${row.userId}`,
            calls: row.calls,
            units: row.units,
          }))}
        />
        <RankTable
          title={t('Connector.Admin.TopClients')}
          rows={data.topClients.map(row => ({
            key: row.clientRowId,
            name: row.name ?? row.clientRowId,
            calls: row.calls,
            units: row.units,
          }))}
        />
      </div>
    </div>
  );
}

function RankTable({
  title,
  rows,
}: {
  title: string;
  rows: Array<{ key: string; name: string; calls: number; units: number }>;
}) {
  const { t, i18n } = useTranslation();
  return (
    <Card className="rounded-xl border-line bg-raised">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-ink-muted">
            {t('Connector.Admin.NoUsage')}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Connector.Admin.Name')}</TableHead>
                <TableHead className="text-right">
                  {t('Connector.Admin.Calls')}
                </TableHead>
                <TableHead className="text-right">
                  {t('Connector.Admin.Units')}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(row => (
                <TableRow key={row.key}>
                  <TableCell className="max-w-[16rem] truncate">
                    {row.name}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {nf(row.calls, i18n.language)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {nf(row.units, i18n.language)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

type Confirm = {
  title: string;
  description: string;
  run: () => Promise<unknown>;
} | null;

function UsersTab() {
  const { t, i18n } = useTranslation();
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const { data, isLoading, error } = useMcpUsersQuery(submitted);
  const update = useMcpUserUpdate();
  const revokeAll = useMcpUserRevokeGrants();
  const revokeOne = useMcpGrantRevoke();
  const [confirm, setConfirm] = useState<Confirm>(null);
  const notify = useNotifyError();
  return (
    <div className="space-y-4">
      <form
        className="flex max-w-md gap-2"
        onSubmit={event => {
          event.preventDefault();
          setSubmitted(query.trim());
        }}
      >
        <Label htmlFor="mcp-user-search" className="sr-only">
          {t('Connector.Admin.SearchUsers')}
        </Label>
        <Input
          id="mcp-user-search"
          value={query}
          maxLength={100}
          placeholder={t('Connector.Admin.SearchUsers')}
          onChange={event => setQuery(event.target.value)}
        />
        <Button type="submit" variant="outline">
          {t('Connector.Admin.Search')}
        </Button>
      </form>
      {isLoading && <p role="status">{t('Connector.Common.Loading')}</p>}
      {error && <p role="alert">{t('Connector.Admin.LoadError')}</p>}
      {data && data.items.length === 0 && (
        <p className="text-ink-muted">{t('Connector.Admin.NoUsers')}</p>
      )}
      <ul className="space-y-3">
        {data?.items.map(user => (
          <li
            key={user.userId}
            className="space-y-3 rounded-xl border border-line bg-raised p-4"
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="font-medium text-ink">
                  {user.name}{' '}
                  {user.suspended && (
                    <Badge variant="secondary">
                      {t('Connector.Admin.Suspended')}
                    </Badge>
                  )}
                </p>
                <p className="truncate text-sm text-ink-muted">{user.email}</p>
                <p className="text-sm text-ink-muted">
                  {t('Connector.Admin.MonthUsage', {
                    calls: nf(user.monthCalls, i18n.language),
                    units: nf(user.monthUnits, i18n.language),
                  })}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={update.isPending}
                  onClick={() =>
                    update.mutate(
                      {
                        userId: user.userId,
                        body: { suspended: !user.suspended },
                      },
                      { onError: notify }
                    )
                  }
                >
                  {user.suspended
                    ? t('Connector.Admin.Restore')
                    : t('Connector.Admin.Suspend')}
                </Button>
                {user.grants.length > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setConfirm({
                        title: t('Connector.Admin.RevokeAllTitle', {
                          name: user.name,
                        }),
                        description: t('Connector.Admin.RevokeDescription'),
                        run: () => revokeAll.mutateAsync(user.userId),
                      })
                    }
                  >
                    {t('Connector.Admin.RevokeAll')}
                  </Button>
                )}
              </div>
            </div>
            {user.grants.length > 0 && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('Connector.Admin.Client')}</TableHead>
                    <TableHead>{t('Connector.Admin.Scopes')}</TableHead>
                    <TableHead>{t('Connector.Admin.LastUsed')}</TableHead>
                    <TableHead>
                      <span className="sr-only">
                        {t('Connector.Admin.Actions')}
                      </span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {user.grants.map(grant => (
                    <TableRow key={grant.id}>
                      <TableCell>{grant.clientName}</TableCell>
                      <TableCell className="max-w-[24rem] text-xs">
                        {grant.scopes.join(' ')}
                      </TableCell>
                      <TableCell>
                        {grant.lastUsedAt
                          ? new Date(grant.lastUsedAt).toLocaleString(
                              i18n.language
                            )
                          : '–'}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setConfirm({
                              title: t('Connector.Admin.RevokeOneTitle', {
                                name: grant.clientName,
                              }),
                              description: t(
                                'Connector.Admin.RevokeDescription'
                              ),
                              run: () => revokeOne.mutateAsync(grant.id),
                            })
                          }
                        >
                          {t('Connector.Admin.Revoke')}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={open => !open && setConfirm(null)}
        title={confirm?.title ?? ''}
        description={confirm?.description ?? ''}
        confirmText={t('Connector.Admin.Revoke')}
        variant="destructive"
        onConfirm={() => {
          const action = confirm;
          setConfirm(null);
          void action?.run().catch(notify);
        }}
      />
    </div>
  );
}

function ClientsTab() {
  const { t, i18n } = useTranslation();
  const { data, isLoading, error } = useMcpClientsQuery();
  const update = useMcpClientUpdate();
  const notify = useNotifyError();
  if (isLoading) return <p role="status">{t('Connector.Common.Loading')}</p>;
  if (error || !data)
    return <p role="alert">{t('Connector.Admin.LoadError')}</p>;
  if (data.length === 0)
    return <p className="text-ink-muted">{t('Connector.Admin.NoClients')}</p>;
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('Connector.Admin.Client')}</TableHead>
            <TableHead>{t('Connector.Admin.Registration')}</TableHead>
            <TableHead className="text-right">
              {t('Connector.Admin.ActiveGrants')}
            </TableHead>
            <TableHead className="text-right">
              {t('Connector.Admin.Calls30d')}
            </TableHead>
            <TableHead className="text-right">
              {t('Connector.Admin.ErrorRate')}
            </TableHead>
            <TableHead>{t('Connector.Admin.LastUsed')}</TableHead>
            <TableHead>{t('Connector.Admin.Enabled')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map(client => (
            <TableRow key={client.id}>
              <TableCell>
                <div className="font-medium">{client.name}</div>
                <div
                  className="max-w-[18rem] truncate text-xs text-ink-muted"
                  title={client.clientId}
                >
                  {client.clientUri ?? client.clientId}
                </div>
              </TableCell>
              <TableCell>
                <Badge variant="outline">{client.registrationType}</Badge>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {nf(client.activeGrants, i18n.language)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {nf(client.calls30d, i18n.language)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {pct(client.errorRate30d, i18n.language)}
              </TableCell>
              <TableCell>
                {client.lastUsedAt
                  ? new Date(client.lastUsedAt).toLocaleDateString(
                      i18n.language
                    )
                  : '–'}
              </TableCell>
              <TableCell>
                <Switch
                  checked={!client.disabled}
                  disabled={update.isPending}
                  aria-label={t('Connector.Admin.ToggleClient', {
                    name: client.name,
                  })}
                  onCheckedChange={checked =>
                    update.mutate(
                      { id: client.id, body: { disabled: !checked } },
                      { onError: notify }
                    )
                  }
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function ToolsTab() {
  const { t, i18n } = useTranslation();
  const { data, isLoading, error } = useMcpToolsQuery();
  const update = useMcpToolUpdate();
  const notify = useNotifyError();
  if (isLoading) return <p role="status">{t('Connector.Common.Loading')}</p>;
  if (error || !data)
    return <p role="alert">{t('Connector.Admin.LoadError')}</p>;
  const saveNumber = (
    name: string,
    field: 'weight' | 'perMinuteLimit',
    raw: string
  ) => {
    const value = raw.trim() === '' ? null : Number(raw);
    if (value !== null && (!Number.isInteger(value) || value < 1)) return;
    update.mutate({ name, body: { [field]: value } }, { onError: notify });
  };
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('Connector.Admin.Tool')}</TableHead>
            <TableHead>{t('Connector.Admin.Risk')}</TableHead>
            <TableHead className="text-right">
              {t('Connector.Admin.Calls30d')}
            </TableHead>
            <TableHead className="text-right">
              {t('Connector.Admin.ErrorRate')}
            </TableHead>
            <TableHead className="text-right">
              {t('Connector.Admin.AvgMs')}
            </TableHead>
            <TableHead>{t('Connector.Admin.Weight')}</TableHead>
            <TableHead>{t('Connector.Admin.PerMinute')}</TableHead>
            <TableHead>{t('Connector.Admin.Enabled')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map(tool => (
            <TableRow key={tool.name}>
              <TableCell>
                <div className="font-mono text-xs">{tool.name}</div>
                <div className="text-xs text-ink-muted">
                  {tool.scopes.join(', ')}
                  {tool.feature ? ` · ${tool.feature}` : ''}
                </div>
              </TableCell>
              <TableCell>
                <Badge
                  variant={
                    tool.risk === 'R4' || tool.risk === 'R3'
                      ? 'default'
                      : 'outline'
                  }
                >
                  {tool.risk}
                </Badge>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {nf(tool.calls30d, i18n.language)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {pct(tool.errorRate30d, i18n.language)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {nf(tool.avgDurationMs, i18n.language)}
              </TableCell>
              <TableCell>
                <Input
                  type="number"
                  min={1}
                  max={1000}
                  className="w-20"
                  aria-label={t('Connector.Admin.WeightFor', {
                    name: tool.name,
                  })}
                  defaultValue={tool.weight ?? ''}
                  placeholder={String(tool.defaultWeight)}
                  onBlur={event => {
                    if (event.target.value !== String(tool.weight ?? ''))
                      saveNumber(tool.name, 'weight', event.target.value);
                  }}
                />
              </TableCell>
              <TableCell>
                <Input
                  type="number"
                  min={1}
                  className="w-24"
                  aria-label={t('Connector.Admin.PerMinuteFor', {
                    name: tool.name,
                  })}
                  defaultValue={tool.perMinuteLimit ?? ''}
                  placeholder="–"
                  onBlur={event => {
                    if (
                      event.target.value !== String(tool.perMinuteLimit ?? '')
                    )
                      saveNumber(
                        tool.name,
                        'perMinuteLimit',
                        event.target.value
                      );
                  }}
                />
              </TableCell>
              <TableCell>
                <Switch
                  checked={tool.enabled}
                  disabled={update.isPending}
                  aria-label={t('Connector.Admin.ToggleTool', {
                    name: tool.name,
                  })}
                  onCheckedChange={checked =>
                    update.mutate(
                      { name: tool.name, body: { enabled: checked } },
                      { onError: notify }
                    )
                  }
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

const FLAG_KEYS = [
  'enabled',
  'readOnly',
  'writesEnabled',
  'registrationEnabled',
  'organizerWritesEnabled',
  'analyticsEnabled',
] as const;
const LIMIT_KEYS = Object.keys(mcpLimitsSchema.shape) as Array<keyof McpLimits>;
const RETENTION_KEYS = Object.keys(mcpRetentionSchema.shape) as Array<
  keyof McpRetention
>;

function SettingsTab() {
  const { t } = useTranslation();
  const { data, isLoading, error } = useMcpOverviewQuery(30);
  const save = useMcpSettingsUpdate();
  const notify = useNotifyError();
  const [limits, setLimits] = useState<Record<string, string>>({});
  const [retention, setRetention] = useState<Record<string, string>>({});
  const [invalid, setInvalid] = useState(false);
  if (isLoading) return <p role="status">{t('Connector.Common.Loading')}</p>;
  if (error || !data)
    return <p role="alert">{t('Connector.Admin.LoadError')}</p>;
  const settings = data.settings;

  const submit = () => {
    const nextLimits = mcpLimitsUpdateSchema.safeParse(
      Object.fromEntries(
        Object.entries(limits)
          .filter(([, v]) => v !== '')
          .map(([k, v]) => [k, Number(v)])
      )
    );
    const nextRetention = mcpRetentionUpdateSchema.safeParse(
      Object.fromEntries(
        Object.entries(retention)
          .filter(([, v]) => v !== '')
          .map(([k, v]) => [k, Number(v)])
      )
    );
    if (!nextLimits.success || !nextRetention.success) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    save.mutate(
      { limits: nextLimits.data, retention: nextRetention.data },
      {
        onError: notify,
        onSuccess: () => {
          setLimits({});
          setRetention({});
          toast({ title: t('Connector.Admin.Saved'), variant: 'success' });
        },
      }
    );
  };

  return (
    <div className="space-y-6">
      <Card className="rounded-xl border-line bg-raised">
        <CardHeader>
          <CardTitle>{t('Connector.Admin.Switches')}</CardTitle>
          <CardDescription>{t('Connector.Admin.SwitchesHint')}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {FLAG_KEYS.map(key => (
            <div
              key={key}
              className="flex items-center justify-between gap-4 rounded-md border border-line p-3"
            >
              <div>
                <Label htmlFor={`mcp-flag-${key}`}>
                  {t(`Connector.Admin.Flags.${key}.Label`)}
                </Label>
                <p className="text-xs text-ink-muted">
                  {t(`Connector.Admin.Flags.${key}.Hint`)}
                </p>
              </div>
              <Switch
                id={`mcp-flag-${key}`}
                checked={settings[key]}
                disabled={save.isPending}
                onCheckedChange={checked =>
                  save.mutate({ [key]: checked }, { onError: notify })
                }
              />
            </div>
          ))}
        </CardContent>
      </Card>
      <Card className="rounded-xl border-line bg-raised">
        <CardHeader>
          <CardTitle>{t('Connector.Admin.LimitsTitle')}</CardTitle>
          <CardDescription>{t('Connector.Admin.LimitsHint')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <legend className="sr-only">
              {t('Connector.Admin.LimitsTitle')}
            </legend>
            {LIMIT_KEYS.map(key => (
              <div key={key} className="space-y-1">
                <Label htmlFor={`mcp-limit-${key}`}>
                  {t(`Connector.Admin.Limits.${key}`)}
                </Label>
                <Input
                  id={`mcp-limit-${key}`}
                  type="number"
                  min={1}
                  placeholder={String(settings.limits[key])}
                  value={limits[key] ?? ''}
                  onChange={event =>
                    setLimits(prev => ({ ...prev, [key]: event.target.value }))
                  }
                />
              </div>
            ))}
          </fieldset>
          <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <legend className="mb-2 font-semibold">
              {t('Connector.Admin.RetentionTitle')}
            </legend>
            {RETENTION_KEYS.map(key => (
              <div key={key} className="space-y-1">
                <Label htmlFor={`mcp-retention-${key}`}>
                  {t(`Connector.Admin.Retention.${key}`)}
                </Label>
                <Input
                  id={`mcp-retention-${key}`}
                  type="number"
                  min={1}
                  placeholder={String(settings.retention[key])}
                  value={retention[key] ?? ''}
                  onChange={event =>
                    setRetention(prev => ({
                      ...prev,
                      [key]: event.target.value,
                    }))
                  }
                />
              </div>
            ))}
          </fieldset>
          {invalid && (
            <p role="alert" className="text-sm text-destructive">
              {t('Connector.Admin.InvalidLimits')}
            </p>
          )}
          <Button disabled={save.isPending} onClick={submit}>
            {t('Connector.Admin.Save')}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

export function AdminMcpPage() {
  const { t } = useTranslation();
  return (
    <AdminPageLayout
      activeItem="mcp"
      breadcrumbs={[
        {
          label: t('Pages.Admin.Navigation.Dashboard'),
          to: PATHNAMES.adminDashboard().to,
        },
        { label: t('Connector.Admin.Nav') },
      ]}
    >
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            {t('Connector.Admin.Title')}
          </h1>
          <p className="text-ink-muted">{t('Connector.Admin.Description')}</p>
        </div>
        <Tabs defaultValue="overview" className="space-y-4">
          <TabsList>
            <TabsTrigger value="overview">
              {t('Connector.Admin.Tabs.Overview')}
            </TabsTrigger>
            <TabsTrigger value="users">
              {t('Connector.Admin.Tabs.Users')}
            </TabsTrigger>
            <TabsTrigger value="clients">
              {t('Connector.Admin.Tabs.Clients')}
            </TabsTrigger>
            <TabsTrigger value="tools">
              {t('Connector.Admin.Tabs.Tools')}
            </TabsTrigger>
            <TabsTrigger value="settings">
              {t('Connector.Admin.Tabs.Settings')}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="overview">
            <OverviewTab />
          </TabsContent>
          <TabsContent value="users">
            <UsersTab />
          </TabsContent>
          <TabsContent value="clients">
            <ClientsTab />
          </TabsContent>
          <TabsContent value="tools">
            <ToolsTab />
          </TabsContent>
          <TabsContent value="settings">
            <SettingsTab />
          </TabsContent>
        </Tabs>
      </div>
    </AdminPageLayout>
  );
}
