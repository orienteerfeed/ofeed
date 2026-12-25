import { useForm, useStore } from '@tanstack/react-form';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import {
  formatMinor,
  minorToInput,
  parseMoneyToMinor,
} from '@/lib/office/money';

import type { PaymentMethod } from './CollectPaymentDialog';
import type { OfficeBalance } from './useOfficeData';

const REASON_MAX = 191;
const KINDS = ['REFUND', 'CORRECTION'] as const;
export type RefundKind = (typeof KINDS)[number];

export interface RefundValues {
  kind: RefundKind;
  method: PaymentMethod;
  amountMinor: number;
  reason: string;
}

export interface RefundDialogProps {
  entry: OfficeBalance;
  /** Most the operator may return now; at most the received amount. */
  maxMinor: number;
  /** Cash in the open drawer of the entry's currency; null without one. */
  drawerMinor: number | null;
  locale: string;
  onCancel: () => void;
  onConfirm: (values: RefundValues) => Promise<void>;
  describeError: (cause: unknown) => string;
}

/** Returns money of one entry. Mount it per entry. */
export function RefundDialog({
  entry,
  maxMinor,
  drawerMinor,
  locale,
  onCancel,
  onConfirm,
  describeError,
}: RefundDialogProps) {
  const { t } = useTranslation();
  const [failure, setFailure] = useState<string | null>(null);
  const form = useForm({
    defaultValues: {
      kind: 'REFUND' as RefundKind,
      method: (drawerMinor === null ? 'QR' : 'CASH') as PaymentMethod,
      amount: minorToInput(maxMinor),
      reason: '',
    },
    onSubmit: async ({ value }) => {
      const amountMinor = parseMoneyToMinor(value.amount);
      const reason = value.reason.trim();
      if (!isValid(amountMinor) || !reason) return;
      setFailure(null);
      try {
        await onConfirm({
          kind: value.kind,
          method: value.method,
          amountMinor,
          reason,
        });
      } catch (cause) {
        setFailure(describeError(cause));
      }
    },
  });
  const values = useStore(form.store, state => state.values);
  const busy = useStore(form.store, state => state.isSubmitting);

  const isValid = (minor: number | null): minor is number =>
    minor !== null && minor >= 1 && minor <= maxMinor;
  const amountMinor = parseMoneyToMinor(values.amount);
  const received = formatMinor(entry.receivedMinor, entry.currency, locale);
  const drawerShort =
    values.method === 'CASH' &&
    drawerMinor !== null &&
    isValid(amountMinor) &&
    amountMinor > drawerMinor;

  return (
    <Dialog open onOpenChange={open => !open && !busy && onCancel()}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={event => {
            event.preventDefault();
            void form.handleSubmit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('Pages.Office.Refund.Title')}</DialogTitle>
            <DialogDescription>
              {t('Pages.Office.Refund.Description', {
                reference: entry.paymentReference,
                amount: received,
              })}
            </DialogDescription>
          </DialogHeader>
          <fieldset className="space-y-3">
            <legend className="sr-only">{t('Pages.Office.Refund.Kind')}</legend>
            {KINDS.map(kind => (
              <label key={kind} className="flex items-start gap-2 text-sm">
                <input
                  type="radio"
                  name="office-refund-kind"
                  className="mt-1"
                  value={kind}
                  checked={values.kind === kind}
                  onChange={() => form.setFieldValue('kind', kind)}
                />
                <span>
                  <span className="font-medium">
                    {t(`Pages.Office.Refund.Kinds.${kind}.Label`)}
                  </span>
                  <span className="block text-muted-foreground">
                    {t(`Pages.Office.Refund.Kinds.${kind}.Hint`)}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="grid gap-2">
            <Label htmlFor="office-refund-amount">
              {t('Pages.Office.Refund.Amount', { currency: entry.currency })}
            </Label>
            <Input
              id="office-refund-amount"
              inputMode="decimal"
              autoComplete="off"
              value={values.amount}
              onChange={event =>
                form.setFieldValue('amount', event.target.value)
              }
              aria-invalid={!isValid(amountMinor)}
              aria-describedby="office-refund-amount-note"
            />
            <p
              id="office-refund-amount-note"
              className={`text-sm ${isValid(amountMinor) ? 'text-muted-foreground' : 'text-destructive'}`}
            >
              {t(
                maxMinor < entry.receivedMinor
                  ? 'Pages.Office.Refund.LimitCashdesk'
                  : 'Pages.Office.Refund.Limit',
                { amount: formatMinor(maxMinor, entry.currency, locale) }
              )}
            </p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="office-refund-method">
              {t('Pages.Office.Refund.Method')}
            </Label>
            <NativeSelect
              id="office-refund-method"
              value={values.method}
              onChange={event =>
                form.setFieldValue(
                  'method',
                  event.target.value === 'CASH' ? 'CASH' : 'QR'
                )
              }
            >
              <option value="CASH" disabled={drawerMinor === null}>
                {t('Pages.Office.Method.CASH')}
              </option>
              <option value="QR">{t('Pages.Office.Refund.Transfer')}</option>
            </NativeSelect>
            {drawerMinor === null && (
              <p className="text-sm text-muted-foreground">
                {t('Pages.Office.Collect.CashNeedsSession')}
              </p>
            )}
            {values.method === 'QR' && (
              <p className="text-sm text-muted-foreground">
                {t('Pages.Office.Refund.TransferHint')}
              </p>
            )}
            {drawerShort && (
              <p role="status" className="text-sm text-destructive">
                {t('Pages.Office.Refund.DrawerShort', {
                  amount: formatMinor(drawerMinor, entry.currency, locale),
                })}
              </p>
            )}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="office-refund-reason">
              {t('Pages.Office.Refund.Reason')}
            </Label>
            <Input
              id="office-refund-reason"
              required
              maxLength={REASON_MAX}
              autoComplete="off"
              value={values.reason}
              onChange={event =>
                form.setFieldValue('reason', event.target.value)
              }
              aria-describedby="office-refund-reason-note"
            />
            <p
              id="office-refund-reason-note"
              className="text-sm text-muted-foreground"
            >
              {t('Pages.Office.Refund.ReasonHint')}
            </p>
          </div>
          {failure && (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={onCancel}
            >
              {t('Pages.Office.Cancel')}
            </Button>
            <Button
              type="submit"
              disabled={busy || !isValid(amountMinor) || !values.reason.trim()}
            >
              {t('Pages.Office.Refund.Confirm')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
