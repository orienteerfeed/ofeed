import {
  formatCzechBankAccount,
  type PaymentMethodType,
  type QrPaymentInstruction,
} from '@repo/shared';
import { Printer, QrCode, WalletCards } from 'lucide-react';
import { useRef } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/atoms';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { QrPaymentActions } from '@/components/molecules/QrPaymentActions';

import { PRINT_FONT_FAMILY, PRINT_PALETTE } from '@/lib/print-palette';

import { formatEntryFee } from './EntryClassCard';

interface EntryPaymentSectionProps {
  eventName: string;
  paymentMethod: PaymentMethodType | null;
  totalAmount: number;
  currency: string;
  qrPayment: QrPaymentInstruction | null;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, character => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      "'": '&#39;',
      '"': '&quot;',
    };
    return entities[character] ?? character;
  });
}

export function EntryPaymentSection({
  eventName,
  paymentMethod,
  totalAmount,
  currency,
  qrPayment,
}: EntryPaymentSectionProps) {
  const { t, i18n } = useTranslation();
  const qrCanvasRef = useRef<HTMLCanvasElement>(null);
  const paymentMethodName = paymentMethod
    ? t(`Pages.Checkout.PaymentMethods.Methods.${paymentMethod}`)
    : t('Pages.Event.EntriesManage.Detail.PaymentMethod.NotSpecified');
  const domesticAccount = qrPayment
    ? formatCzechBankAccount(qrPayment.bankAccountIban)
    : null;
  const paymentRows: Array<[string, string]> = qrPayment
    ? [
        ...(domesticAccount
          ? [
              [
                t('Pages.Event.EntriesManage.Detail.Payment.Account'),
                domesticAccount,
              ] as [string, string],
            ]
          : []),
        [
          t('Pages.Event.EntriesManage.Detail.Payment.Iban'),
          qrPayment.bankAccountIban,
        ],
        [
          t('Pages.Event.EntriesManage.Detail.Payment.VariableSymbol'),
          qrPayment.paymentReference,
        ],
        [
          t('Pages.Event.EntriesManage.Detail.Payment.ConstantSymbol'),
          qrPayment.constantSymbol,
        ],
        [
          t('Pages.Event.EntriesManage.Detail.Payment.RecipientMessage'),
          qrPayment.recipientMessage,
        ],
      ]
    : [];

  const handlePrint = () => {
    const canvas = qrCanvasRef.current;
    if (!canvas || !qrPayment) return;

    const rows = paymentRows
      .map(
        ([label, value]) =>
          `<div class="row"><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`
      )
      .join('');
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;
    printWindow.opener = null;

    printWindow.document.write(`<!doctype html>
      <html><head><title>${escapeHtml(t('Pages.Event.EntriesManage.Detail.Payment.Title'))}</title>
      <style>
        body { color: ${PRINT_PALETTE.ink}; font-family: ${PRINT_FONT_FAMILY}; margin: 32px; }
        main { margin: 0 auto; max-width: 520px; text-align: center; }
        img { height: 220px; margin: 20px 0; width: 220px; }
        dl { margin: 0; text-align: left; }
        .row { border-top: 1px solid ${PRINT_PALETTE.line}; display: grid; gap: 12px; grid-template-columns: 1fr 1.5fr; padding: 10px 0; }
        dt { color: ${PRINT_PALETTE.inkMuted}; } dd { font-variant-numeric: tabular-nums; margin: 0; overflow-wrap: anywhere; text-align: right; }
      </style></head><body><main>
        <h1>${escapeHtml(t('Pages.Event.EntriesManage.Detail.Payment.Title'))}</h1>
        <p>${escapeHtml(eventName)}</p>
        <img src="${canvas.toDataURL('image/png')}" alt="" />
        <dl>${rows}<div class="row"><dt>${escapeHtml(
          t('Pages.Event.EntriesManage.Detail.Payment.Amount')
        )}</dt><dd>${escapeHtml(formatEntryFee(totalAmount, currency, i18n.language))}</dd></div></dl>
      </main></body></html>`);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <WalletCards className="h-5 w-5" />
          {t('Pages.Event.EntriesManage.Detail.Payment.Title')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="text-muted-foreground">
            {t('Pages.Event.EntriesManage.Detail.Payment.Method')}
          </span>
          <span className="font-medium">{paymentMethodName}</span>
        </div>
        {totalAmount === 0 ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t('Pages.Checkout.NoPaymentRequired')}
          </p>
        ) : paymentMethod === 'QR_PAYMENT' ? (
          qrPayment ? (
            <>
              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                {/* QR codes need a white quiet zone to scan in both themes. */}
                <div className="w-fit justify-self-center rounded-md bg-white p-2 sm:order-2 sm:justify-self-end">
                  <QRCodeCanvas
                    ref={qrCanvasRef}
                    value={qrPayment.payload}
                    size={256}
                    style={{ width: 112, height: 112 }}
                    level="M"
                    marginSize={4}
                    aria-label={t(
                      'Pages.Event.EntriesManage.Detail.Payment.QrCodeAriaLabel'
                    )}
                  />
                </div>
                <dl className="divide-y divide-line rounded-xl border border-line text-sm sm:order-1">
                  {paymentRows.map(([label, value]) => (
                    <div
                      key={label}
                      className="grid gap-2 px-3 py-2 sm:grid-cols-2"
                    >
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="break-all text-right tabular-nums">
                        {value}
                      </dd>
                    </div>
                  ))}
                  <div className="grid gap-2 px-3 py-2 sm:grid-cols-2">
                    <dt className="text-muted-foreground">
                      {t('Pages.Event.EntriesManage.Detail.Payment.Amount')}
                    </dt>
                    <dd className="text-right font-semibold tabular-nums">
                      {formatEntryFee(totalAmount, currency, i18n.language)}
                    </dd>
                  </div>
                </dl>
              </div>
              <QrPaymentActions canvasRef={qrCanvasRef} />
              <div className="flex justify-center">
                <Button type="button" variant="outline" onClick={handlePrint}>
                  <Printer className="h-4 w-4" />
                  {t('Pages.Event.EntriesManage.Detail.Payment.Print')}
                </Button>
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t(
                'Pages.Event.EntriesManage.Detail.Payment.QrDetailsUnavailable'
              )}
            </p>
          )
        ) : (
          <div className="flex items-center gap-2 rounded-md bg-surface p-3 text-sm text-ink-muted">
            <QrCode className="h-4 w-4 shrink-0" />
            {t('Pages.Event.EntriesManage.Detail.Payment.ReferenceOnly')}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
