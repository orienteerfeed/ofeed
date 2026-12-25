import { gql } from '@apollo/client';
import { useQuery } from '@apollo/client/react';
import { useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/atoms';
import { BackLink } from '@/components/molecules';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useEvent } from '@/hooks/useEvent';
import PATHNAMES from '@/lib/paths/pathnames';
import { EventManageLayout } from '@/templates/EventManageLayout';

export const RADIO_PUNCHES = gql`
  query EventRadioPunches(
    $eventId: String!
    $beforeId: Int
    $limit: Int
    $controlCode: Int
    $card: Float
    $deviceId: String
    $unmatchedOnly: Boolean
  ) {
    eventRadioPunches(
      eventId: $eventId
      beforeId: $beforeId
      limit: $limit
      controlCode: $controlCode
      card: $card
      deviceId: $deviceId
      unmatchedOnly: $unmatchedOnly
    ) {
      hasMore
      items {
        id
        deviceId
        deviceName
        receivedAt
        punchTime
        controlCode
        card
        superseded
        competitorName
        className
      }
    }
  }
`;

type RadioPunch = {
  id: number;
  deviceId: string;
  deviceName: string;
  receivedAt: string;
  punchTime: string;
  controlCode: number;
  card: number;
  superseded: boolean;
  competitorName: string | null;
  className: string | null;
};

const PAGE_SIZE = 100;
const POLL_MS = 5_000;

/** Empty or partial input means "no filter" rather than an invalid request. */
function integerFilter(value: string, min: number): number | undefined {
  if (!/^-?\d+$/.test(value.trim())) return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= min ? parsed : undefined;
}

export function EventRadioPunchesPage() {
  const { eventId } = useParams({
    from: '/events/$eventId/manage/insights/punches',
  });
  const { t, i18n } = useTranslation();
  const label = (key: string, options?: Record<string, unknown>): string =>
    String(
      t(
        `Pages.Insights.RadioPunches.${key}` as 'Pages.Insights.RadioPunches.Title',
        options as never
      )
    );
  const { event } = useEvent(eventId);
  const timeZone = event?.timezone ?? 'UTC';
  const time = (value: string) =>
    new Date(value).toLocaleTimeString(i18n.language, { timeZone });

  const [control, setControl] = useState('');
  const [card, setCard] = useState('');
  const [device, setDevice] = useState<{ id: string; name: string }>();
  const [unmatchedOnly, setUnmatchedOnly] = useState(false);
  const [beforeId, setBeforeId] = useState<number>();

  const { data, error, loading } = useQuery<{
    eventRadioPunches: { hasMore: boolean; items: RadioPunch[] };
  }>(RADIO_PUNCHES, {
    variables: {
      eventId,
      beforeId,
      limit: PAGE_SIZE,
      controlCode: integerFilter(control, -2),
      card: integerFilter(card, 1),
      deviceId: device?.id,
      unmatchedOnly,
    },
    // Older pages are immutable; only the newest page needs polling.
    pollInterval: beforeId ? 0 : POLL_MS,
    fetchPolicy: 'network-only',
  });
  const items = data?.eventRadioPunches.items ?? [];

  const controlLabel = (code: number) =>
    code === 0
      ? label('Start')
      : code === -1
        ? label('Finish')
        : code === -2
          ? label('Check')
          : String(code);

  return (
    <EventManageLayout eventId={eventId} active="insights">
      <section className="container mx-auto min-w-0 space-y-6 px-4 py-6">
        <BackLink to={PATHNAMES.eventInsights(eventId).url}>
          {t('Pages.Insights.Title')}
        </BackLink>
        <header className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight text-ink">
            {label('Title')}
          </h1>
          <p className="text-sm text-muted-foreground">
            {event?.name} · {timeZone}
          </p>
        </header>

        <div className="flex flex-wrap items-end gap-4">
          <label className="block space-y-2 text-sm font-medium">
            {label('ControlFilter')}
            <Input
              inputMode="numeric"
              value={control}
              onChange={e => {
                setControl(e.target.value);
                setBeforeId(undefined);
              }}
            />
          </label>
          <label className="block space-y-2 text-sm font-medium">
            {label('Card')}
            <Input
              inputMode="numeric"
              value={card}
              onChange={e => {
                setCard(e.target.value);
                setBeforeId(undefined);
              }}
            />
          </label>
          <label className="flex items-center gap-2 pb-2 text-sm font-medium">
            <Checkbox
              checked={unmatchedOnly}
              onCheckedChange={value => {
                setUnmatchedOnly(value === true);
                setBeforeId(undefined);
              }}
            />
            {label('UnmatchedOnly')}
          </label>
          {device && (
            <Button
              variant="outline"
              onClick={() => {
                setDevice(undefined);
                setBeforeId(undefined);
              }}
            >
              {label('ClearDevice', { name: device.name })}
            </Button>
          )}
        </div>
        <p className="text-sm text-muted-foreground">{label('Help')}</p>

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{label('Error')}</AlertDescription>
          </Alert>
        )}
        {loading && !data && (
          <p role="status" className="text-sm text-muted-foreground">
            {label('Loading')}
          </p>
        )}
        {data && items.length === 0 && (
          <p className="text-sm text-muted-foreground">{label('Empty')}</p>
        )}

        {items.length > 0 && (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader className="bg-surface">
                <TableRow>
                  {[
                    'PunchTime',
                    'ReceivedAt',
                    'Device',
                    'Control',
                    'Card',
                    'Competitor',
                    'Class',
                  ].map(key => (
                    <TableHead className="whitespace-nowrap" key={key}>
                      {label(key)}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map(punch => (
                  <TableRow
                    key={punch.id}
                    className={
                      punch.superseded ? 'text-muted-foreground' : undefined
                    }
                  >
                    <TableCell className="tabular-nums">
                      {time(punch.punchTime)}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {time(punch.receivedAt)}
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="link"
                        className="h-auto p-0"
                        onClick={() => {
                          setDevice({
                            id: punch.deviceId,
                            name: punch.deviceName,
                          });
                          setBeforeId(undefined);
                        }}
                      >
                        {punch.deviceName}
                      </Button>
                    </TableCell>
                    <TableCell>{controlLabel(punch.controlCode)}</TableCell>
                    <TableCell className="tabular-nums">{punch.card}</TableCell>
                    <TableCell>
                      {punch.competitorName ?? label('Unmatched')}
                    </TableCell>
                    <TableCell>{punch.className ?? '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        <div className="flex gap-3">
          {beforeId && (
            <Button variant="outline" onClick={() => setBeforeId(undefined)}>
              {label('Newest')}
            </Button>
          )}
          {data?.eventRadioPunches.hasMore && (
            <Button
              variant="outline"
              onClick={() => setBeforeId(items.at(-1)?.id)}
            >
              {label('Older')}
            </Button>
          )}
        </div>
      </section>
    </EventManageLayout>
  );
}
