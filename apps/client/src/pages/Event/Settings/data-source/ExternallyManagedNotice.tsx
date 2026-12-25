import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { sourceCapabilities } from '@repo/event-core';
import type { EventDataSourceValue } from '@repo/shared';
import { Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { DATA_SOURCE_I18N } from './EventDataSourceExplanation';

export interface ExternallyManagedNoticeProps {
  source: EventDataSourceValue | null | undefined;
  /** What the surrounding page would otherwise offer (classes, uploads...). */
  subject: 'classes' | 'uploads';
}

/**
 * Says why competition data cannot be changed here when another system owns
 * them (ADR 0022). Renders nothing where OFeed accepts the change.
 */
export function ExternallyManagedNotice({
  source,
  subject,
}: ExternallyManagedNoticeProps) {
  const { t } = useTranslation();
  if (!source) return null;
  const capabilities = sourceCapabilities(source);
  // Uploads: refused where only the integration writes (QuickEvent, MeOS,
  // ORIS). Classes: read-only wherever OFeed does not own them.
  const managedElsewhere =
    subject === 'uploads'
      ? !capabilities.manualCompetitionUpload
      : !capabilities.manageClassesInOfeed;
  if (!managedElsewhere) return null;
  const system = t(`Pages.Event.Settings.DataSource.Source.${source}`);
  return (
    <Alert role="note">
      <Info aria-hidden className="h-4 w-4" />
      <AlertTitle>
        {t(`${DATA_SOURCE_I18N}.Managed.Title`, { system })}
      </AlertTitle>
      <AlertDescription>
        {t(`${DATA_SOURCE_I18N}.Managed.${subject}`, { system })}
      </AlertDescription>
    </Alert>
  );
}
