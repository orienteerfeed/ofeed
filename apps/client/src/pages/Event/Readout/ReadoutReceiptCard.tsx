import { CheckCircle2, Info, Printer, Trash2, XCircle } from 'lucide-react';
import { isSiacBatteryLow } from '@repo/event-core';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

import {
  cardNumberFromTransponder,
  formatClock,
  formatDuration,
  receiptTone,
} from './readout-format';
import { batteryText } from './receipt-layout';
import type { ReadoutReason, ReadoutReceipt } from './useReadoutReceipt';

const K = 'Pages.Readout.Receipt';

export function receiptStatusLabel(t: TFunction, status: string): string {
  return t(`${K}.Status.${status}`, { defaultValue: status });
}

export function receiptReasonText(t: TFunction, reason: ReadoutReason): string {
  return t(`${K}.Reasons.${reason.code}`, {
    control: reason.controlCode ?? '',
    position: reason.position ?? '',
    defaultValue: reason.code,
  });
}

const TONE_CLASS = {
  success:
    'border-emerald-600 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100',
  error: 'border-destructive bg-destructive/10 text-destructive',
  neutral: 'border-line bg-surface text-ink',
} as const;

export interface ReadoutReceiptCardProps {
  receipt: ReadoutReceipt;
  onPrint?: () => void;
  /** Opens the confirmation to remove the readout; hidden when absent. */
  onVoid?: (() => void) | undefined;
}

/** Time with the place, bold for the best of the class. */
function RankedTime({
  ms,
  place,
}: {
  ms: number | null;
  place: number | null;
}) {
  return (
    <span className={cn(place === 1 && 'font-semibold')}>
      {formatDuration(ms)}
      {place !== null && (
        <span className="ml-1 text-muted-foreground">({place})</span>
      )}
    </span>
  );
}

/**
 * Result of one readout as the operator needs it at the finish: the status
 * first (colour, icon and text), the reason of a fault, then the splits.
 */
export function ReadoutReceiptCard({
  receipt,
  onPrint,
  onVoid,
}: ReadoutReceiptCardProps) {
  const { t, i18n } = useTranslation();
  const { result, competitor } = receipt;
  const timeZone = receipt.timeZone;
  const card = cardNumberFromTransponder(receipt.transponderId);
  const status = result?.status ?? null;
  const tone = status ? receiptTone(status) : 'neutral';
  const Icon =
    tone === 'success' ? CheckCircle2 : tone === 'error' ? XCircle : Info;
  const reasons = result?.reasons ?? [];
  const battery = receipt.card?.battery ?? null;
  const batteryLow = battery !== null && isSiacBatteryLow(battery) === true;

  return (
    <section
      aria-label={t(`${K}.Title`)}
      className="space-y-4 rounded-lg border p-4"
      data-testid="readout-receipt"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-xl font-semibold">
            {competitor
              ? `${competitor.lastname} ${competitor.firstname}`
              : t(`${K}.CardOnly`, { card })}
          </h3>
          <p className="text-sm text-muted-foreground">
            {[
              competitor?.className,
              competitor?.organisation,
              competitor?.registration,
              t(`${K}.Card`, { card }),
              result?.course
                ? t(`${K}.Course`, { name: result.course.name })
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {receipt.rentalCard && (
            <Badge variant="outline" className="mt-2">
              {t(`${K}.RentalCard`)}
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {onPrint && (
            <Button variant="outline" size="sm" onClick={onPrint}>
              <Printer aria-hidden="true" />
              {t(`${K}.Print`)}
            </Button>
          )}
          {onVoid && (
            <Button variant="outline" size="sm" onClick={onVoid}>
              <Trash2 aria-hidden="true" />
              {t('Pages.Readout.Void.Action')}
            </Button>
          )}
        </div>
      </div>

      {result ? (
        <div
          role="status"
          data-tone={tone}
          className={cn('rounded-md border-2 p-3', TONE_CLASS[tone])}
        >
          <p className="flex items-center gap-2 text-2xl font-bold">
            <Icon aria-hidden="true" className="size-7 shrink-0" />
            {receiptStatusLabel(t, result.status)}
            {result.officialTimeMs !== null && (
              <span className="ml-2 tabular-nums">
                {formatDuration(result.officialTimeMs)}
              </span>
            )}
            {result.position !== null && (
              <span className="ml-2 text-lg font-semibold">
                {t(`${K}.PlaceOf`, {
                  position: result.position,
                  total: Math.max(result.finishedCount, result.position),
                })}
                {result.behindMs !== null && result.behindMs > 0 && (
                  <span className="ml-1 tabular-nums">
                    +{formatDuration(result.behindMs)}
                  </span>
                )}
              </span>
            )}
          </p>
          {reasons.length > 0 && (
            <ul className="mt-2 list-disc space-y-0.5 pl-6 text-sm">
              {reasons.map((reason, index) => (
                <li key={`${reason.code}-${reason.position ?? index}`}>
                  {receiptReasonText(t, reason)}
                </li>
              ))}
            </ul>
          )}
          {result.evaluatedStatus !== result.status && (
            <p className="mt-2 text-sm">
              {t(`${K}.EvaluatedAs`, {
                status: receiptStatusLabel(t, result.evaluatedStatus),
              })}
            </p>
          )}
        </div>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          {t(`${K}.NotAssigned`, { card })}
        </p>
      )}

      <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
        <div>
          <dt className="text-muted-foreground">{t(`${K}.Check`)}</dt>
          <dd className="tabular-nums">
            {formatClock(receipt.card?.checkMs ?? null, timeZone)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t(`${K}.Start`)}</dt>
          <dd className="tabular-nums">
            {formatClock(
              result?.startMs ?? receipt.card?.startMs ?? null,
              timeZone
            )}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t(`${K}.Finish`)}</dt>
          <dd className="tabular-nums">
            {formatClock(
              result?.finishMs ?? receipt.card?.finishMs ?? null,
              timeZone
            )}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t(`${K}.Time`)}</dt>
          <dd className="tabular-nums">
            {formatDuration(result?.officialTimeMs ?? null)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t(`${K}.ReadAt`)}</dt>
          <dd className="tabular-nums">
            {formatClock(Date.parse(receipt.readAt), timeZone)}
          </dd>
        </div>
        {result?.position != null && result.lossToBestSplitsMs !== null && (
          <div>
            <dt className="text-muted-foreground">
              {t(`${K}.LossToBestSplits`)}
            </dt>
            <dd className="tabular-nums">
              +{formatDuration(result.lossToBestSplitsMs)}
            </dd>
          </div>
        )}
        {result?.status === 'OK' && result.paceMsPerKm !== null && (
          <div>
            <dt className="text-muted-foreground">{t(`${K}.Pace`)}</dt>
            <dd className="tabular-nums">
              {t(`${K}.PaceValue`, {
                value: formatDuration(result.paceMsPerKm),
              })}
            </dd>
          </div>
        )}
        {battery && (
          <div>
            <dt className="text-muted-foreground">{t(`${K}.Battery`)}</dt>
            <dd
              className={cn(
                'tabular-nums',
                batteryLow && 'font-semibold text-destructive'
              )}
            >
              {batteryText(t, battery, i18n.language)}
            </dd>
          </div>
        )}
      </dl>

      {result && result.splits.length > 0 ? (
        <Table aria-label={t(`${K}.Splits`)}>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">#</TableHead>
              <TableHead>{t(`${K}.Control`)}</TableHead>
              <TableHead className="text-right">{t(`${K}.Leg`)}</TableHead>
              <TableHead className="text-right">{t(`${K}.Split`)}</TableHead>
              <TableHead className="text-right">{t(`${K}.Loss`)}</TableHead>
              <TableHead>{t(`${K}.State`)}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.splits.map(split => (
              <TableRow
                key={split.position}
                data-state={split.state}
                className={cn(
                  (split.state === 'MISSING' ||
                    split.state === 'WRONG_ORDER') &&
                    'bg-destructive/10 font-medium text-destructive'
                )}
              >
                <TableCell>{split.position}</TableCell>
                <TableCell>{split.controlCode}</TableCell>
                <TableCell className="text-right tabular-nums">
                  <RankedTime ms={split.legMs} place={split.legPlace} />
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  <RankedTime ms={split.cumulativeMs} place={split.place} />
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {split.legLossMs !== null &&
                    `+${formatDuration(split.legLossMs)}`}
                </TableCell>
                <TableCell>
                  {split.state !== 'OK' && (
                    <Badge
                      variant={
                        split.state === 'ACCEPTED' ? 'outline' : 'destructive'
                      }
                    >
                      {t(`${K}.SplitState.${split.state}`)}
                    </Badge>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {result.finishLeg && (
              <TableRow>
                <TableCell />
                <TableCell>{t(`${K}.Finish`)}</TableCell>
                <TableCell className="text-right tabular-nums">
                  <RankedTime
                    ms={result.finishLeg.legMs}
                    place={result.finishLeg.legPlace}
                  />
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  <RankedTime
                    ms={result.officialTimeMs}
                    place={result.position}
                  />
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {result.finishLeg.legLossMs !== null &&
                    `+${formatDuration(result.finishLeg.legLossMs)}`}
                </TableCell>
                <TableCell />
              </TableRow>
            )}
          </TableBody>
        </Table>
      ) : (
        receipt.card &&
        receipt.card.punches.length > 0 && (
          <p className="text-sm">
            {t(`${K}.Punches`, {
              codes: receipt.card.punches
                .map(punch => punch.controlCode)
                .join(', '),
            })}
          </p>
        )
      )}
      {result && result.extraPunches.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {t(`${K}.ExtraPunches`, {
            codes: result.extraPunches
              .map(punch => punch.controlCode)
              .join(', '),
          })}
        </p>
      )}
    </section>
  );
}
