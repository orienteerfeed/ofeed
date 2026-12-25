import { readoutWritesResults } from '@repo/event-core';
import { useParams } from '@tanstack/react-router';
import {
  Bluetooth,
  Cpu,
  ListOrdered,
  Plug,
  PlugZap,
  RotateCcw,
  Trash2,
  Unplug,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ConnectionIndicator } from '@/components/molecules';
import { Alert } from '@/components/organisms';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useEvent } from '@/hooks/useEvent';
import { useEventAccess } from '@/hooks/useEventAccess';
import { useOfflineSync } from '@/hooks/useOfflineSync';
import { useReadoutStation } from '@/hooks/useReadoutStation';
import type { LocalReadout } from '@/lib/sportident/station-controller';
import {
  SI_BAUD_RATES,
  SI_DEFAULT_BAUD_RATE,
} from '@/lib/sportident/web-serial';
import { useUser } from '@/stores/auth/auth-store';
import type { Event } from '@/types/event';
import { EventManageLayout } from '@/templates/EventManageLayout';

import { readAutoPrint, writeAutoPrint } from './print-receipt';
import { PrinterSettingsPanel } from './PrinterSettingsPanel';
import {
  cardNumberFromTransponder,
  formatClock,
  formatDuration,
  formatRunningTime,
  receiptTone,
} from './readout-format';
import { ReadoutAssignDialog } from './ReadoutAssignDialog';
import { ReadoutReceiptCard, receiptStatusLabel } from './ReadoutReceiptCard';
import { useEventReadouts, type ServerReadout } from './useEventReadouts';
import { ReadoutVoidDialog, type ReadoutVoidTarget } from './ReadoutVoidDialog';
import { useReadoutReceipt } from './useReadoutReceipt';
import { useReceiptPrinter } from './useReceiptPrinter';
import { useReceiptPrintQueue } from './useReceiptPrintQueue';

const storage = (): Storage | undefined =>
  typeof window === 'undefined' ? undefined : window.localStorage;

const LOCAL_STATUS_VARIANT: Record<
  LocalReadout['status'],
  'default' | 'secondary' | 'destructive' | 'outline'
> = {
  SAVING: 'outline',
  RECORDED: 'secondary',
  FAILED: 'destructive',
  READ_ERROR: 'destructive',
};

/**
 * Cards are read in one system only: with timing software as the data source
 * the readout is closed, the server refuses it too.
 */
export function EventReadoutPage() {
  const { eventId } = useParams({ from: '/events/$eventId/manage/readout' });
  const { t } = useTranslation();
  const { event, loading } = useEvent(eventId);
  const source = event?.dataSource ?? null;
  const blocked = source !== null && !readoutWritesResults(source);

  // Without a connection the event stays unknown and the station must work.
  if (!blocked && (event || !loading)) {
    return <ReadoutWorkstation eventId={eventId} event={event} />;
  }
  return (
    <EventManageLayout eventId={eventId} active="readout">
      <section className="space-y-4">
        <h1 className="text-[28px] leading-tight font-bold tracking-tight text-ink">
          {t('Pages.Readout.Title')}
        </h1>
        {blocked && (
          <Alert
            role="status"
            severity="info"
            title={t('Pages.Readout.BlockedTitle', {
              source: t(`Pages.Event.Settings.DataSource.Source.${source}`),
            })}
          >
            {t('Pages.Readout.Blocked')}
          </Alert>
        )}
      </section>
    </EventManageLayout>
  );
}

function ReadoutWorkstation({
  eventId,
  event,
}: {
  eventId: string;
  event: Event | undefined;
}) {
  const { t } = useTranslation();
  const user = useUser();
  const access = useEventAccess(eventId);
  // Offline (access not loadable) the server stays the authority via grants.
  const readoutDenied =
    !access.loading && access.error === null && !access.can('timing.readout');
  const sync = useOfflineSync(eventId);
  const timeZone = event?.timezone ?? 'UTC';
  const referenceEpochMs = useMemo(() => {
    const parsed = event?.date ? Date.parse(event.date) : Number.NaN;
    return Number.isFinite(parsed) ? parsed : Date.now();
  }, [event?.date]);
  const { snapshot, controller, serialSupported, bluetoothSupported } =
    useReadoutStation({ timeZone, referenceEpochMs, sync });
  const serverReadouts = useEventReadouts(eventId);
  const [baudRate, setBaudRate] = useState<number>(SI_DEFAULT_BAUD_RATE);
  const [simulatedCard, setSimulatedCard] = useState('8001234');
  const [assigning, setAssigning] = useState<ServerReadout | null>(null);
  const [simulatorError, setSimulatorError] = useState<string | null>(null);
  // Readout chosen in a table; null follows the newest readout.
  const [selectedReadout, setSelectedReadout] = useState<string | null>(null);
  const [autoPrint, setAutoPrint] = useState(() => readAutoPrint(storage()));
  const [voiding, setVoiding] = useState<ReadoutVoidTarget | null>(null);
  const [voidError, setVoidError] = useState<string | null>(null);
  // Command ids of readouts removed here; hidden before OFeed confirms it.
  const [voided, setVoided] = useState<ReadonlySet<string>>(() => new Set());
  const visibleServerReadouts = (serverReadouts.data ?? []).filter(
    readout => !voided.has(readout.commandId)
  );

  // The newest card read here; the server knows it by its command id.
  const latestLocalCommandId =
    snapshot.readouts.find(
      readout =>
        readout.status === 'RECORDED' &&
        readout.commandId !== null &&
        !voided.has(readout.commandId)
    )?.commandId ?? null;
  useEffect(() => {
    // A new card at the station takes over the receipt panel.
    if (latestLocalCommandId !== null) setSelectedReadout(null);
  }, [latestLocalCommandId]);
  const receiptId =
    selectedReadout ??
    latestLocalCommandId ??
    visibleServerReadouts[0]?.id ??
    null;
  const receipt = useReadoutReceipt(eventId, receiptId);

  const printer = useReceiptPrinter(event?.name ?? '');
  const printQueue = useReceiptPrintQueue({
    eventId,
    enabled: autoPrint,
    readouts: snapshot.readouts,
    voided,
    print: printer.print,
  });

  const changeAutoPrint = (enabled: boolean) => {
    setAutoPrint(enabled);
    writeAutoPrint(storage(), enabled);
  };

  const connected =
    snapshot.phase === 'ready' || snapshot.phase === 'configuring';

  const simulate = async () => {
    setSimulatorError(null);
    const cardNumber = Number(simulatedCard);
    if (!Number.isSafeInteger(cardNumber) || cardNumber < 1) {
      setSimulatorError(t('Pages.Readout.Station.InvalidCard'));
      return;
    }
    try {
      await controller.simulateCard({ cardNumber });
    } catch (cause) {
      setSimulatorError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const voidTarget = (commandId: string, card: string): ReadoutVoidTarget => {
    const server = serverReadouts.data?.find(
      readout => readout.commandId === commandId
    );
    const competitor =
      server?.competitor ??
      (receipt.data?.commandId === commandId ? receipt.data.competitor : null);
    return {
      commandId,
      card,
      competitor: competitor
        ? `${competitor.lastname} ${competitor.firstname} (${competitor.className})`
        : null,
    };
  };

  const voidReadout = async (
    target: ReadoutVoidTarget,
    reason: string | null
  ) => {
    setVoiding(null);
    if (!user) return;
    setVoidError(null);
    try {
      await sync.enqueue({
        organizationId: null,
        actorId: user.id,
        commandType: 'readout.void',
        aggregateId: target.commandId,
        payload: { readoutCommandId: target.commandId, reason },
      });
      setVoided(previous => new Set(previous).add(target.commandId));
      setSelectedReadout(null);
    } catch (cause) {
      setVoidError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const assign = async (competitorId: number) => {
    if (!assigning || !user) return;
    await sync.enqueue({
      organizationId: null,
      actorId: user.id,
      commandType: 'readout.assign',
      aggregateId: assigning.commandId,
      payload: { readoutCommandId: assigning.commandId, competitorId },
    });
    setSelectedReadout(assigning.id);
    setAssigning(null);
  };

  return (
    <EventManageLayout eventId={eventId} active="readout">
      <section className="space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-[28px] leading-tight font-bold tracking-tight text-ink">
              {t('Pages.Readout.Title')}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {t('Pages.Readout.Description')}
            </p>
          </div>
          <ConnectionIndicator
            indicator={sync.indicator}
            onRetry={sync.retryNow}
          />
        </header>

        <section
          aria-labelledby="readout-station"
          className="space-y-4 rounded-lg border p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="readout-station" className="text-lg font-semibold">
              {t('Pages.Readout.Station.Title')}
            </h2>
            <Badge
              variant={snapshot.phase === 'error' ? 'destructive' : 'outline'}
              data-phase={snapshot.phase}
            >
              {t(`Pages.Readout.Station.Phase.${snapshot.phase}`)}
              {snapshot.source &&
                ` · ${t(`Pages.Readout.Station.Source.${snapshot.source}`)}`}
              {snapshot.station &&
                ` · ${t('Pages.Readout.Station.StationCode', { code: snapshot.station.stationCode })}`}
            </Badge>
          </div>

          {!connected ? (
            <div className="flex flex-wrap items-end gap-3">
              <div className="grid gap-2">
                <Label htmlFor="readout-baud">
                  {t('Pages.Readout.Station.BaudRate')}
                </Label>
                <Select
                  value={String(baudRate)}
                  onValueChange={value => setBaudRate(Number(value))}
                >
                  <SelectTrigger id="readout-baud" className="w-32">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SI_BAUD_RATES.map(rate => (
                      <SelectItem key={rate} value={String(rate)}>
                        {rate}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                onClick={() => void controller.connectSerial(baudRate)}
                disabled={!serialSupported || !sync.ready || readoutDenied}
              >
                <Plug aria-hidden="true" />
                {t('Pages.Readout.Station.Connect')}
              </Button>
              <Button
                onClick={() => void controller.connectBluetooth()}
                disabled={!bluetoothSupported || !sync.ready || readoutDenied}
              >
                <Bluetooth aria-hidden="true" />
                {t('Pages.Readout.Station.ConnectBluetooth')}
              </Button>
              <Button
                variant="outline"
                onClick={() => void controller.connectSimulator()}
                disabled={!sync.ready || readoutDenied}
              >
                <Cpu aria-hidden="true" />
                {t('Pages.Readout.Station.Simulator')}
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-end gap-3">
              <Button
                variant="outline"
                onClick={() => void controller.disconnect()}
              >
                <Unplug aria-hidden="true" />
                {t('Pages.Readout.Station.Disconnect')}
              </Button>
              {snapshot.source === 'simulator' && (
                <>
                  <div className="grid gap-2">
                    <Label htmlFor="readout-sim-card">
                      {t('Pages.Readout.Station.SimulatedCard')}
                    </Label>
                    <Input
                      id="readout-sim-card"
                      inputMode="numeric"
                      className="w-40"
                      value={simulatedCard}
                      onChange={change => setSimulatedCard(change.target.value)}
                    />
                  </div>
                  <Button
                    onClick={() => void simulate()}
                    disabled={snapshot.phase !== 'ready'}
                  >
                    <PlugZap aria-hidden="true" />
                    {t('Pages.Readout.Station.Simulate')}
                  </Button>
                </>
              )}
            </div>
          )}

          {readoutDenied && (
            <p role="alert" className="text-sm text-destructive">
              {t('Pages.Readout.Station.NoPermission')}
            </p>
          )}
          {!serialSupported && (
            <p className="text-sm text-muted-foreground">
              {t('Pages.Readout.Station.Unsupported')}
            </p>
          )}
          {!bluetoothSupported && (
            <p className="text-sm text-muted-foreground">
              {t('Pages.Readout.Station.BluetoothUnsupported')}
            </p>
          )}
          {bluetoothSupported && !connected && (
            <p className="text-xs text-muted-foreground">
              {t('Pages.Readout.Station.BluetoothHint')}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {t('Pages.Readout.Station.HardwareNote')}
          </p>
          {snapshot.readingCard !== null && (
            <p role="status" className="font-medium">
              {t('Pages.Readout.Station.Reading', {
                card: snapshot.readingCard,
              })}
            </p>
          )}
          {snapshot.warnings.length > 0 && (
            <ul className="list-disc pl-5 text-sm text-amber-700 dark:text-amber-400">
              {snapshot.warnings.map(warning => (
                <li key={warning}>
                  {t(`Pages.Readout.Station.Warnings.${warning}`)}
                </li>
              ))}
            </ul>
          )}
          {(snapshot.error || simulatorError) && (
            <p role="alert" className="text-sm text-destructive">
              {simulatorError ?? snapshot.error}
            </p>
          )}
        </section>

        <section aria-labelledby="readout-receipt" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="readout-receipt" className="text-lg font-semibold">
              {t('Pages.Readout.Receipt.Title')}
            </h2>
            <div className="flex items-center gap-2">
              <Switch
                id="readout-auto-print"
                checked={autoPrint}
                onCheckedChange={changeAutoPrint}
              />
              <Label htmlFor="readout-auto-print">
                {t('Pages.Readout.Receipt.AutoPrint')}
              </Label>
            </div>
          </div>
          <PrinterSettingsPanel
            printer={printer}
            serialSupported={serialSupported}
          />
          {printer.error && (
            <p role="alert" className="text-sm text-destructive">
              {t('Pages.Readout.Receipt.PrintFailed', {
                message: printer.error,
              })}
            </p>
          )}
          {printQueue.missed.length > 0 && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-2 text-sm text-destructive"
            >
              {t('Pages.Readout.Receipt.NotPrinted', {
                cards: printQueue.missed.join(', '),
              })}
              <Button size="sm" variant="ghost" onClick={printQueue.dismiss}>
                {t('Pages.Readout.Receipt.Dismiss')}
              </Button>
            </div>
          )}
          {voidError && (
            <p role="alert" className="text-sm text-destructive">
              {t('Pages.Readout.Void.Failed', { message: voidError })}
            </p>
          )}
          {receiptId === null ? (
            <p className="text-sm text-muted-foreground">
              {t('Pages.Readout.Receipt.Empty')}
            </p>
          ) : receipt.data ? (
            <ReadoutReceiptCard
              receipt={receipt.data}
              onPrint={() => {
                if (receipt.data) void printer.print(receipt.data);
              }}
              onVoid={
                readoutDenied || receipt.data.readoutStatus === 'VOIDED'
                  ? undefined
                  : () => {
                      const data = receipt.data;
                      if (data) {
                        setVoiding(
                          voidTarget(
                            data.commandId,
                            cardNumberFromTransponder(data.transponderId)
                          )
                        );
                      }
                    }
              }
            />
          ) : (
            <p role="status" className="text-sm text-muted-foreground">
              {t('Pages.Readout.Receipt.Waiting')}
            </p>
          )}
        </section>

        <section aria-labelledby="readout-local" className="space-y-2">
          <h2 id="readout-local" className="text-lg font-semibold">
            {t('Pages.Readout.Local.Title')}
          </h2>
          {snapshot.readouts.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('Pages.Readout.Local.Empty')}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('Pages.Readout.Columns.Time')}</TableHead>
                  <TableHead>{t('Pages.Readout.Columns.Card')}</TableHead>
                  <TableHead>{t('Pages.Readout.Columns.Punches')}</TableHead>
                  <TableHead>{t('Pages.Readout.Columns.Start')}</TableHead>
                  <TableHead>{t('Pages.Readout.Columns.Finish')}</TableHead>
                  <TableHead>{t('Pages.Readout.Columns.Result')}</TableHead>
                  <TableHead>{t('Pages.Readout.Columns.Status')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {snapshot.readouts.map(readout => (
                  <TableRow key={readout.id}>
                    <TableCell>
                      {formatClock(readout.readAtMs, timeZone)}
                    </TableCell>
                    <TableCell>
                      {readout.cardNumber}
                      {readout.cardType && (
                        <span className="ml-1 text-xs text-muted-foreground">
                          {readout.cardType}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>{readout.punchCount}</TableCell>
                    <TableCell>
                      {formatClock(readout.startMs, timeZone)}
                    </TableCell>
                    <TableCell>
                      {formatClock(readout.finishMs, timeZone)}
                    </TableCell>
                    <TableCell>
                      {formatRunningTime(readout.startMs, readout.finishMs)}
                    </TableCell>
                    <TableCell className="space-x-2">
                      <Badge variant={LOCAL_STATUS_VARIANT[readout.status]}>
                        {t(`Pages.Readout.Local.Status.${readout.status}`)}
                      </Badge>
                      {readout.duplicate && (
                        <Badge variant="outline">
                          {t('Pages.Readout.Local.Duplicate')}
                        </Badge>
                      )}
                      {readout.message && (
                        <span className="text-xs text-destructive">
                          {readout.message}
                        </span>
                      )}
                      {readout.commandId && voided.has(readout.commandId) && (
                        <Badge variant="outline">
                          {t('Pages.Readout.Void.Removed')}
                        </Badge>
                      )}
                      {readout.status === 'RECORDED' &&
                        readout.commandId &&
                        !voided.has(readout.commandId) && (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                setSelectedReadout(readout.commandId)
                              }
                            >
                              <ListOrdered aria-hidden="true" />
                              {t('Pages.Readout.Receipt.Show')}
                            </Button>
                            {!readoutDenied && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  if (readout.commandId) {
                                    setVoiding(
                                      voidTarget(
                                        readout.commandId,
                                        String(readout.cardNumber)
                                      )
                                    );
                                  }
                                }}
                              >
                                <Trash2 aria-hidden="true" />
                                {t('Pages.Readout.Void.Action')}
                              </Button>
                            )}
                          </>
                        )}
                      {controller.canRetry(readout.id) && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void controller.retry(readout.id)}
                        >
                          <RotateCcw aria-hidden="true" />
                          {t('Pages.Readout.Local.Retry')}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>

        <section aria-labelledby="readout-server" className="space-y-2">
          <h2 id="readout-server" className="text-lg font-semibold">
            {t('Pages.Readout.Server.Title')}
          </h2>
          {serverReadouts.error ? (
            <p className="text-sm text-muted-foreground">
              {t('Pages.Readout.Server.Unavailable')}
            </p>
          ) : visibleServerReadouts.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('Pages.Readout.Server.Empty')}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('Pages.Readout.Columns.Time')}</TableHead>
                  <TableHead>{t('Pages.Readout.Columns.Card')}</TableHead>
                  <TableHead>{t('Pages.Readout.Columns.Competitor')}</TableHead>
                  <TableHead>{t('Pages.Readout.Columns.Punches')}</TableHead>
                  <TableHead>{t('Pages.Readout.Columns.Result')}</TableHead>
                  <TableHead>{t('Pages.Readout.Columns.Status')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleServerReadouts.map(readout => (
                  <TableRow
                    key={readout.id}
                    data-selected={readout.id === receipt.data?.readoutId}
                    className="data-[selected=true]:bg-muted"
                  >
                    <TableCell>
                      {formatClock(Date.parse(readout.readAt), timeZone)}
                    </TableCell>
                    <TableCell>
                      {cardNumberFromTransponder(readout.transponderId)}
                    </TableCell>
                    <TableCell>
                      {readout.competitor
                        ? `${readout.competitor.lastname} ${readout.competitor.firstname} (${readout.competitor.className})`
                        : '–'}
                    </TableCell>
                    <TableCell>{readout.punchCount}</TableCell>
                    <TableCell>
                      {readout.competitor && (
                        <Badge
                          variant={
                            receiptTone(readout.competitor.status) === 'error'
                              ? 'destructive'
                              : receiptTone(readout.competitor.status) ===
                                  'success'
                                ? 'secondary'
                                : 'outline'
                          }
                        >
                          {receiptStatusLabel(t, readout.competitor.status)}
                          {readout.competitor.time !== null &&
                            ` ${formatDuration(readout.competitor.time * 1000)}`}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="space-x-2">
                      <Badge
                        variant={
                          readout.status === 'ASSIGNED'
                            ? 'secondary'
                            : readout.status === 'DUPLICATE'
                              ? 'outline'
                              : 'destructive'
                        }
                      >
                        {t(`Pages.Readout.Server.Status.${readout.status}`)}
                      </Badge>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setSelectedReadout(readout.id)}
                      >
                        <ListOrdered aria-hidden="true" />
                        {t('Pages.Readout.Receipt.Show')}
                      </Button>
                      {!readoutDenied && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setVoiding(
                              voidTarget(
                                readout.commandId,
                                cardNumberFromTransponder(readout.transponderId)
                              )
                            )
                          }
                        >
                          <Trash2 aria-hidden="true" />
                          {t('Pages.Readout.Void.Action')}
                        </Button>
                      )}
                      {!readoutDenied &&
                        (readout.status === 'UNKNOWN_CARD' ||
                          readout.status === 'AMBIGUOUS') && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setAssigning(readout)}
                          >
                            {t('Pages.Readout.Server.Assign')}
                          </Button>
                        )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
      </section>
      <ReadoutAssignDialog
        open={assigning !== null}
        cardLabel={
          assigning ? cardNumberFromTransponder(assigning.transponderId) : ''
        }
        classes={event?.classes ?? []}
        onCancel={() => setAssigning(null)}
        onConfirm={assign}
      />
      <ReadoutVoidDialog
        target={voiding}
        onCancel={() => setVoiding(null)}
        onConfirm={(target, reason) => void voidReadout(target, reason)}
      />
    </EventManageLayout>
  );
}
