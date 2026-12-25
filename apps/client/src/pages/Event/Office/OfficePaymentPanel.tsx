import { QRCodeSVG } from 'qrcode.react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatMinor, parseMoneyToMinor } from '@/lib/office/money';

import type { PaymentMethod } from './CollectPaymentDialog';
import type { DuePayment } from './office-view';
import { PANEL } from './OfficeHome';
import { useOfficeQrPayment } from './useOfficeData';

export interface OfficePaymentPanelProps {
  eventId: string;
  payment: DuePayment;
  /** Open cash desk in the currency of the order and cash offered. */
  cashAvailable: boolean;
  /** Without it the operator only shows the QR code. */
  canCollect: boolean;
  locale: string;
  onPaid: (method: PaymentMethod, amountMinor: number) => Promise<void>;
  onOtherAmount: () => void;
  onLater: () => void;
  describeError: (cause: unknown) => string;
}

/** Payment of a whole order: the QR code at once, or cash with the change. */
export function OfficePaymentPanel({
  eventId,
  payment,
  cashAvailable,
  canCollect,
  locale,
  onPaid,
  onOtherAmount,
  onLater,
  describeError,
}: OfficePaymentPanelProps) {
  const { t } = useTranslation();
  const known = payment.qrPayment !== undefined;
  const lookup = useOfficeQrPayment(eventId, known ? null : payment.entryId);
  const qr = known ? payment.qrPayment : lookup.qrPayment;
  const [received, setReceived] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const { dueMinor: due, currency } = payment;
  const money = (minor: number) => formatMinor(minor, currency, locale);
  // A payment waiting for the synchronization makes the server's code stale.
  const qrMatches = qr != null && Math.round(qr.amount * 100) === due;
  const receivedMinor = received.trim() ? parseMoneyToMinor(received) : due;
  const change = receivedMinor === null ? null : receivedMinor - due;

  const pay = async (method: PaymentMethod) => {
    setBusy(true);
    setFailure(null);
    try {
      await onPaid(method, due);
    } catch (cause) {
      setFailure(describeError(cause));
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="office-payment" className={`${PANEL} space-y-5`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="office-payment" className="text-lg font-semibold">
          {t('Pages.Office.Payment.Title', {
            reference: payment.paymentReference,
          })}
        </h2>
        <p className="text-3xl font-bold text-ink tabular-nums">{money(due)}</p>
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        <div className="space-y-3">
          <h3 className="font-semibold">{t('Pages.Office.Method.QR')}</h3>
          {qr && qrMatches ? (
            <>
              {/* The code needs a white quiet zone to scan in both themes. */}
              <div className="w-full max-w-72 rounded-lg bg-white p-2">
                <QRCodeSVG
                  value={qr.payload}
                  level="M"
                  marginSize={2}
                  className="h-auto w-full"
                  role="img"
                  aria-label={t('Pages.Office.Payment.QrLabel', {
                    amount: money(due),
                  })}
                />
              </div>
              <p className="text-sm text-ink-muted tabular-nums">
                {qr.bankAccountName && (
                  <span className="block">{qr.bankAccountName}</span>
                )}
                {qr.bankAccountIban.replace(/(.{4})(?=.)/g, '$1 ')}
              </p>
              {canCollect && (
                <Button
                  size="lg"
                  className="w-full max-w-72"
                  disabled={busy}
                  onClick={() => void pay('QR')}
                >
                  {t('Pages.Office.Payment.QrReceived')}
                </Button>
              )}
            </>
          ) : (
            <p
              role={lookup.error ? 'alert' : 'status'}
              className="text-sm text-ink-muted"
            >
              {t(
                lookup.loading
                  ? 'Pages.Office.Loading'
                  : lookup.error
                    ? 'Pages.Office.Payment.QrFailed'
                    : qr
                      ? 'Pages.Office.Payment.QrStale'
                      : 'Pages.Office.Payment.QrNotOffered'
              )}
            </p>
          )}
        </div>
        {canCollect && (
          <div className="space-y-3">
            <h3 className="font-semibold">{t('Pages.Office.Method.CASH')}</h3>
            {cashAvailable ? (
              <form
                className="space-y-3"
                onSubmit={event => {
                  event.preventDefault();
                  if (change !== null && change >= 0) void pay('CASH');
                }}
              >
                <div className="grid gap-2">
                  <Label htmlFor="office-cash-received">
                    {t('Pages.Office.Payment.Received', { currency })}
                  </Label>
                  <Input
                    id="office-cash-received"
                    inputMode="decimal"
                    autoComplete="off"
                    className="h-11 text-lg tabular-nums"
                    value={received}
                    onChange={event => setReceived(event.target.value)}
                    aria-invalid={change === null || change < 0}
                  />
                </div>
                <p role="status" className="text-sm tabular-nums">
                  {change === null
                    ? t('Pages.Office.InvalidAmount')
                    : change < 0
                      ? t('Pages.Office.Payment.Missing', {
                          amount: money(-change),
                        })
                      : t('Pages.Office.Payment.Change', {
                          amount: money(change),
                        })}
                </p>
                <Button
                  type="submit"
                  size="lg"
                  variant={qrMatches ? 'outline' : 'default'}
                  className="w-full"
                  disabled={busy || change === null || change < 0}
                >
                  {t('Pages.Office.Payment.CashReceived')}
                </Button>
              </form>
            ) : (
              <p className="text-sm text-ink-muted">
                {t('Pages.Office.Payment.NoCash')}
              </p>
            )}
          </div>
        )}
      </div>
      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
      <div className="flex flex-wrap gap-2 border-t border-line pt-4">
        <Button variant="outline" disabled={busy} onClick={onLater}>
          {t('Pages.Office.Payment.Later')}
        </Button>
        {canCollect && (
          <Button variant="ghost" disabled={busy} onClick={onOtherAmount}>
            {t('Pages.Office.Payment.OtherAmount')}
          </Button>
        )}
      </div>
    </section>
  );
}
