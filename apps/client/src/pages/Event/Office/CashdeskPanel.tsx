import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { Cashdesk } from '@/hooks/useCashdesk';
import { formatMinor, parseMoneyToMinor } from '@/lib/office/money';

interface CashdeskPanelProps {
  cashdesk: Cashdesk;
  currency: string | null;
  canOpen: boolean;
  canClose: boolean;
  ready: boolean;
  locale: string;
  describeError: (cause: unknown) => string;
  /** Called with the message after the desk opened or closed. */
  onDone: (message: string) => void;
  /** Why the desk must not close now. */
  closeBlocked?: string | null;
}

export function CashdeskPanel({
  cashdesk,
  currency,
  canOpen,
  canClose,
  ready,
  locale,
  describeError,
  onDone,
  closeBlocked = null,
}: CashdeskPanelProps) {
  const { t } = useTranslation();
  const [opening, setOpening] = useState('0');
  const [closing, setClosing] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const session = cashdesk.session;

  const run = async (action: () => Promise<void>, done: string) => {
    setBusy(true);
    setFailure(null);
    try {
      await action();
      onDone(done);
    } catch (cause) {
      setFailure(describeError(cause));
    } finally {
      setBusy(false);
    }
  };

  const openingMinor = parseMoneyToMinor(opening);
  const closingMinor = parseMoneyToMinor(closing);

  return (
    <section
      aria-labelledby="office-cashdesk"
      className="space-y-4 rounded-xl border border-line bg-raised p-4"
    >
      <h2 id="office-cashdesk" className="text-lg font-semibold">
        {t('Pages.Office.Cashdesk.Title')}
      </h2>

      {!session ? (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {t('Pages.Office.Cashdesk.Closed')}
          </p>
          {currency === null ? (
            <p role="alert" className="text-sm text-destructive">
              {t('Pages.Office.Cashdesk.NoCurrency')}
            </p>
          ) : (
            <div className="flex flex-wrap items-end gap-3">
              <div className="grid gap-2">
                <Label htmlFor="office-opening">
                  {t('Pages.Office.Cashdesk.Opening', { currency })}
                </Label>
                <Input
                  id="office-opening"
                  inputMode="decimal"
                  className="w-40"
                  value={opening}
                  onChange={event => setOpening(event.target.value)}
                  aria-invalid={openingMinor === null}
                />
              </div>
              <Button
                disabled={!ready || !canOpen || busy || openingMinor === null}
                onClick={() =>
                  openingMinor !== null &&
                  void run(
                    () => cashdesk.open(currency, openingMinor),
                    t('Pages.Office.Cashdesk.Opened')
                  )
                }
              >
                {t('Pages.Office.Cashdesk.Open')}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-muted-foreground">
                {t('Pages.Office.Cashdesk.OpenedAt')}
              </dt>
              <dd>{new Date(session.openedAtMs).toLocaleTimeString(locale)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">
                {t('Pages.Office.Cashdesk.OpeningBalance')}
              </dt>
              <dd>
                {formatMinor(session.openingMinor, session.currency, locale)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">
                {t('Pages.Office.Cashdesk.Receipts')}
              </dt>
              <dd data-testid="office-receipt-count">
                {session.payments.length}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">
                {t('Pages.Office.Cashdesk.ExpectedCash')}
              </dt>
              <dd data-testid="office-expected-cash">
                {formatMinor(
                  cashdesk.expectedMinor ?? 0,
                  session.currency,
                  locale
                )}
              </dd>
            </div>
          </dl>

          {session.payments.length > 0 && (
            <ul className="divide-y rounded-md border text-sm">
              {session.payments.map(payment => (
                <li
                  key={payment.commandId}
                  className="flex justify-between gap-3 px-3 py-2"
                >
                  <span>
                    {new Date(payment.paidAtMs).toLocaleTimeString(locale)} ·{' '}
                    {payment.paymentReference} ·{' '}
                    {t(`Pages.Office.Method.${payment.method}`)}
                  </span>
                  <span className="tabular-nums">
                    {formatMinor(payment.amountMinor, session.currency, locale)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <div className="grid gap-3 sm:grid-cols-[12rem_1fr_auto] sm:items-end">
            <div className="grid gap-2">
              <Label htmlFor="office-closing">
                {t('Pages.Office.Cashdesk.Counted', {
                  currency: session.currency,
                })}
              </Label>
              <Input
                id="office-closing"
                inputMode="decimal"
                value={closing}
                onChange={event => setClosing(event.target.value)}
                aria-invalid={closing !== '' && closingMinor === null}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="office-close-note">
                {t('Pages.Office.Cashdesk.Note')}
              </Label>
              <Textarea
                id="office-close-note"
                rows={1}
                maxLength={500}
                value={note}
                onChange={event => setNote(event.target.value)}
              />
            </div>
            <Button
              variant="destructive"
              disabled={
                !ready ||
                !canClose ||
                busy ||
                closingMinor === null ||
                closeBlocked !== null
              }
              onClick={() =>
                closingMinor !== null &&
                void run(async () => {
                  await cashdesk.close(closingMinor, note);
                  setClosing('');
                  setNote('');
                }, t('Pages.Office.Cashdesk.CloseQueued'))
              }
            >
              {t('Pages.Office.Cashdesk.Close')}
            </Button>
          </div>
          {closeBlocked && (
            <p role="status" className="text-sm text-muted-foreground">
              {closeBlocked}
            </p>
          )}
          {closingMinor !== null && cashdesk.expectedMinor !== null && (
            <p className="text-sm text-muted-foreground">
              {t('Pages.Office.Cashdesk.LocalDifference', {
                amount: formatMinor(
                  closingMinor - cashdesk.expectedMinor,
                  session.currency,
                  locale
                ),
              })}
            </p>
          )}
        </div>
      )}

      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
    </section>
  );
}
