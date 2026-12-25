import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDate } from '@/lib/date';
import { Link } from '@tanstack/react-router';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { OrganizerEventSummary } from './organizer.gql';
import { describeApiError } from './organizer.utils';
import { useOrganizerLabels } from './useOrganizerLabels';

/** Inline loading indicator for organizer sections. */
export function SectionLoading({ label }: { label: string }) {
  return (
    <div
      role="status"
      className="flex items-center gap-2 py-6 text-sm text-ink-muted"
    >
      <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
      {label}
    </div>
  );
}

/** Shows the server message of a failed organizer operation. */
export function ApiErrorAlert({
  error,
  title,
}: {
  error: unknown;
  title?: string;
}) {
  const { t } = useTranslation();
  const info = describeApiError(error);
  const message =
    info.kind === 'forbidden'
      ? t('Pages.Organizer.Errors.Forbidden')
      : info.kind === 'notFound'
        ? t('Pages.Organizer.Errors.NotFound')
        : info.message;
  return (
    <Alert variant="destructive">
      <AlertCircle aria-hidden />
      <AlertTitle>{title ?? t('Pages.Organizer.Errors.Generic')}</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

/** Events of a workspace with links to the event settings. */
export function OrganizerEventsTable({
  events,
}: {
  events: readonly OrganizerEventSummary[];
}) {
  const { t } = useTranslation();
  const labels = useOrganizerLabels();
  if (events.length === 0) {
    return (
      <p className="py-6 text-sm text-ink-muted">
        {t('Pages.Organizer.Events.Empty')}
      </p>
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('Pages.Organizer.Events.Name')}</TableHead>
          <TableHead>{t('Pages.Organizer.Events.Date')}</TableHead>
          <TableHead className="hidden sm:table-cell">
            {t('Pages.Organizer.Events.Location')}
          </TableHead>
          <TableHead>{t('Pages.Organizer.Events.Role')}</TableHead>
          <TableHead className="hidden md:table-cell">
            {t('Pages.Organizer.Events.Organization')}
          </TableHead>
          <TableHead>{t('Pages.Organizer.Events.Visibility')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {events.map(event => (
          <TableRow key={event.id}>
            <TableCell className="font-medium">
              <Link
                to="/events/$eventId/manage"
                params={{ eventId: event.id }}
                className="hover:underline"
              >
                {event.name}
              </Link>
            </TableCell>
            <TableCell>{formatDate(event.date)}</TableCell>
            <TableCell className="hidden sm:table-cell">
              {event.location ?? '—'}
            </TableCell>
            <TableCell>
              <div className="flex flex-wrap gap-1">
                {[
                  ...event.myRoles.map(role => labels.eventRole(role as never)),
                  ...event.myOrganizationRoles.map(role =>
                    labels.organizationRole(role as never)
                  ),
                ].map(label => (
                  <Badge key={label} variant="outline">
                    {label}
                  </Badge>
                ))}
              </div>
            </TableCell>
            <TableCell className="hidden md:table-cell">
              {event.organizationName ?? '—'}
            </TableCell>
            <TableCell>
              <Badge variant={event.published ? 'default' : 'secondary'}>
                {event.published
                  ? t('Pages.Organizer.Events.Published')
                  : t('Pages.Organizer.Events.Draft')}
              </Badge>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
