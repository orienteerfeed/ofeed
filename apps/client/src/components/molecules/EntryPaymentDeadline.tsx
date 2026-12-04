import { Clock } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function EntryPaymentDeadline({
  entry,
}: {
  entry: {
    status: string;
    paid: boolean;
    paymentMethod: string | null;
    paymentDueAt?: string | Date | null | undefined;
  };
}) {
  const { t, i18n } = useTranslation();
  if (
    entry.status !== 'RECEIVED' ||
    entry.paid ||
    entry.paymentMethod === 'CASH' ||
    !entry.paymentDueAt
  )
    return null;
  return (
    <p
      role="status"
      className="flex items-start gap-2 rounded-md border border-warning/50 bg-warning/10 p-3 text-sm text-ink"
    >
      <Clock
        aria-hidden="true"
        className="mt-0.5 h-4 w-4 shrink-0 text-warning"
      />
      {t('EntryPaymentExpiry.Deadline', {
        date: new Date(entry.paymentDueAt).toLocaleString(i18n.language),
      })}
    </p>
  );
}
