import { useEffect, useState } from 'react';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { minorToInput, parseMoneyToMinor } from '@/lib/office/money';

import type { OfficeBalance } from './useOfficeData';

export type PaymentMethod = 'CASH' | 'QR';

interface CollectPaymentDialogProps {
  entry: OfficeBalance | null;
  /** Cash needs an open cashdesk session in the entry's currency. */
  cashAvailable: boolean;
  onCancel: () => void;
  onConfirm: (method: PaymentMethod, amountMinor: number) => Promise<void>;
  describeError: (cause: unknown) => string;
}

export function CollectPaymentDialog({
  entry,
  cashAvailable,
  onCancel,
  onConfirm,
  describeError,
}: CollectPaymentDialogProps) {
  const { t } = useTranslation();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (!entry) return;
    setAmount(
      entry.outstandingMinor > 0 ? minorToInput(entry.outstandingMinor) : ''
    );
    setMethod(cashAvailable ? 'CASH' : 'QR');
    setFailure(null);
  }, [entry, cashAvailable]);

  const amountMinor = parseMoneyToMinor(amount);
  const invalidAmount =
    amount !== '' && (amountMinor === null || amountMinor < 1);

  const confirm = async () => {
    if (amountMinor === null || amountMinor < 1) return;
    setBusy(true);
    setFailure(null);
    try {
      await onConfirm(method, amountMinor);
    } catch (cause) {
      setFailure(describeError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={entry !== null} onOpenChange={next => !next && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Pages.Office.Collect.Title')}</DialogTitle>
          <DialogDescription>
            {entry &&
              t('Pages.Office.Collect.Description', {
                reference: entry.paymentReference,
                currency: entry.currency,
              })}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="office-collect-amount">
              {t('Pages.Office.Collect.Amount', {
                currency: entry?.currency ?? '',
              })}
            </Label>
            <Input
              id="office-collect-amount"
              inputMode="decimal"
              value={amount}
              onChange={event => setAmount(event.target.value)}
              aria-invalid={invalidAmount}
            />
            {invalidAmount && (
              <p className="text-sm text-destructive">
                {t('Pages.Office.InvalidAmount')}
              </p>
            )}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="office-collect-method">
              {t('Pages.Office.Collect.Method')}
            </Label>
            <Select
              value={method}
              onValueChange={value => setMethod(value as PaymentMethod)}
            >
              <SelectTrigger id="office-collect-method">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="CASH" disabled={!cashAvailable}>
                  {t('Pages.Office.Method.CASH')}
                </SelectItem>
                <SelectItem value="QR">
                  {t('Pages.Office.Method.QR')}
                </SelectItem>
              </SelectContent>
            </Select>
            {!cashAvailable && (
              <p className="text-sm text-muted-foreground">
                {t('Pages.Office.Collect.CashNeedsSession')}
              </p>
            )}
          </div>
          {failure && (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={busy}>
            {t('Pages.Office.Cancel')}
          </Button>
          <Button
            onClick={confirm}
            disabled={busy || amountMinor === null || amountMinor < 1}
          >
            {t('Pages.Office.Collect.Confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
