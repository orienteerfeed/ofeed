import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatMinor } from '@/lib/office/money';

import { useCashdeskSessions } from './useOfficeData';

/** All cash desk sessions of the event with their closing. */
export function CashdeskSessions({
  eventId,
  locale,
}: {
  eventId: string;
  locale: string;
}) {
  const { t } = useTranslation();
  const { data, error } = useCashdeskSessions(eventId, true);
  const sessions = data ?? [];
  return (
    <section aria-labelledby="office-sessions" className="space-y-3">
      <h2 id="office-sessions" className="text-lg font-semibold">
        {t('Pages.Office.Sessions.Title')}
      </h2>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {t('Pages.Office.Sessions.Unavailable')}
        </p>
      ) : sessions.length === 0 ? (
        <p className="text-sm text-ink-muted">
          {t('Pages.Office.Sessions.Empty')}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Pages.Office.Sessions.Opened')}</TableHead>
              <TableHead>{t('Pages.Office.Sessions.Status')}</TableHead>
              <TableHead className="text-right">
                {t('Pages.Office.Sessions.Opening')}
              </TableHead>
              <TableHead className="text-right">
                {t('Pages.Office.Sessions.Cash')}
              </TableHead>
              <TableHead className="text-right">
                {t('Pages.Office.Sessions.Receipts')}
              </TableHead>
              <TableHead className="text-right">
                {t('Pages.Office.Sessions.Difference')}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sessions.map(session => (
              <TableRow key={session.clientId}>
                <TableCell>
                  {new Date(session.openedAt).toLocaleString(locale)}
                </TableCell>
                <TableCell>
                  <Badge variant={session.closedAt ? 'secondary' : 'outline'}>
                    {session.closedAt
                      ? t('Pages.Office.Sessions.Closed')
                      : t('Pages.Office.Sessions.Open')}
                  </Badge>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatMinor(session.openingMinor, session.currency, locale)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatMinor(session.cashMinor, session.currency, locale)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {session.receiptCount}
                </TableCell>
                <TableCell
                  className={`text-right tabular-nums ${
                    (session.differenceMinor ?? 0) < 0 ? 'text-destructive' : ''
                  }`}
                >
                  {session.differenceMinor === null
                    ? '—'
                    : formatMinor(
                        session.differenceMinor,
                        session.currency,
                        locale
                      )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
