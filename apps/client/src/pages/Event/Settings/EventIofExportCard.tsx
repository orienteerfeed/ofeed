import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useApi } from '@/hooks/useApi';
import { ENDPOINTS } from '@/lib/api/endpoints';
import type { EventUiPermission } from '@/lib/event-access';
import { toast } from '@/utils/toast';

export const IOF_EXPORT_DOCUMENTS = [
  { document: 'start-list', permission: 'startlist.read' },
  { document: 'result-list', permission: 'results.read' },
  { document: 'course-data', permission: 'courses.read' },
  { document: 'entry-list', permission: 'entries.read' },
] as const satisfies readonly {
  document: string;
  permission: EventUiPermission;
}[];

export type IofExportDocument =
  (typeof IOF_EXPORT_DOCUMENTS)[number]['document'];

const K = 'Pages.Event.Settings.IofExport';

export interface EventIofExportCardProps {
  eventId: string;
  can: (permission: EventUiPermission) => boolean;
}

/**
 * IOF XML 3.0 downloads (ADR 0023). Each document is offered only with the
 * read permission of its data; the server checks it again.
 */
export function EventIofExportCard({ eventId, can }: EventIofExportCardProps) {
  const { t } = useTranslation();
  const api = useApi();
  const [loading, setLoading] = useState<IofExportDocument | null>(null);
  const documents = IOF_EXPORT_DOCUMENTS.filter(({ permission }) =>
    can(permission)
  );

  if (documents.length === 0) return null;

  const download = async (document: IofExportDocument) => {
    setLoading(document);
    try {
      const blob = await api.getBlob(ENDPOINTS.iofExport(eventId, document));
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement('a');
      link.href = url;
      link.download = `${eventId}-${document}.xml`;
      window.document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      toast({
        title: t(`${K}.Failed`),
        description: cause instanceof Error ? cause.message : String(cause),
        variant: 'error',
      });
    } finally {
      setLoading(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t(`${K}.Title`)}</CardTitle>
        <CardDescription>{t(`${K}.Description`)}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {documents.map(({ document }) => (
            <Button
              key={document}
              variant="outline"
              disabled={loading !== null}
              onClick={() => void download(document)}
            >
              {loading === document ? (
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              ) : (
                <Download aria-hidden="true" className="size-4" />
              )}
              {t(`${K}.Documents.${document}`)}
            </Button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t(`${K}.PrivacyHint`)}</p>
      </CardContent>
    </Card>
  );
}
