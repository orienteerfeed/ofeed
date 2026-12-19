import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  EVENT_DATA_SOURCE_SETTINGS,
  SET_EVENT_DATA_SOURCE,
  type EventDataSource,
  type EventDataSourceSettingsData,
  type SetEventDataSourceData,
} from '@/pages/Organizer/organizer.gql';
import {
  ApiErrorAlert,
  SectionLoading,
} from '@/pages/Organizer/OrganizerParts';
import { toast } from '@/utils/toast';
import { useMutation, useQuery } from '@apollo/client/react';
import { AlertTriangle, Info, Loader2, Lock } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { EventDataSourceExplanation } from './data-source/EventDataSourceExplanation';
import { EventDataSourceOptions } from './data-source/EventDataSourceOptions';
import { EVENT_SOURCE_CONNECTION } from './data-source/event-source-connection.gql';
import { EVENT_OVERVIEW } from '../Overview/event-overview';
const K = 'Pages.Event.Settings.DataSource';

export interface EventDataSourceCardProps {
  eventId: string;
  canUpdate: boolean;
  /** Called after the source changed (e.g. to show or hide the ORIS sync tab). */
  onChanged?: () => Promise<unknown> | void;
}

/**
 * System of record of the event (ADR 0022). Only the chosen system's channel
 * writes classes, competitors and results; the server refuses a source that
 * could not keep the existing data in sync.
 */
export function EventDataSourceCard({
  eventId,
  canUpdate,
  onChanged,
}: EventDataSourceCardProps) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<EventDataSource | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const { data, loading, error } = useQuery<EventDataSourceSettingsData>(
    EVENT_DATA_SOURCE_SETTINGS,
    { variables: { eventId } }
  );
  const [save, { loading: saving }] = useMutation<SetEventDataSourceData>(
    SET_EVENT_DATA_SOURCE,
    {
      // The checklist and connection status depend on the source.
      refetchQueries: [
        { query: EVENT_OVERVIEW, variables: { eventId } },
        { query: EVENT_SOURCE_CONNECTION, variables: { eventId } },
      ],
      // The settings object has no `id`, so write the result back explicitly.
      update: (cache, result) => {
        const updated = result.data?.setEventDataSource;
        if (!updated) return;
        cache.writeQuery<EventDataSourceSettingsData>({
          query: EVENT_DATA_SOURCE_SETTINGS,
          variables: { eventId },
          data: { eventDataSourceSettings: updated },
        });
      },
    }
  );

  const settings = data?.eventDataSourceSettings;
  const current = selected ?? settings?.source ?? null;
  const label = (source: EventDataSource) => t(`${K}.Source.${source}`);

  const submit = async (source: EventDataSource | null) => {
    if (!settings || source === settings.source) return;
    setFailure(null);
    try {
      await save({ variables: { eventId, source } });
      setSelected(null);
      toast({ title: t(`${K}.Saved`), variant: 'success' });
      await onChanged?.();
    } catch (saveError: unknown) {
      setFailure(saveError);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t(`${K}.Title`)}</CardTitle>
        <CardDescription>{t(`${K}.Description`)}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading && !data ? (
          <SectionLoading label={t('Pages.Organizer.Loading')} />
        ) : error && !data ? (
          <ApiErrorAlert error={error} />
        ) : settings ? (
          <form
            className="space-y-4"
            onSubmit={event => {
              event.preventDefault();
              void submit(current);
            }}
          >
            {settings.source === null ? (
              <div
                role="status"
                className="flex items-start gap-2 rounded-md border border-line p-3 text-sm"
              >
                <AlertTriangle
                  aria-hidden
                  className="mt-0.5 h-4 w-4 shrink-0"
                />
                <div className="space-y-2">
                  <p className="font-medium">{t(`${K}.NotSet.Title`)}</p>
                  <p className="text-ink-muted">
                    {t(`${K}.NotSet.Description`)}
                  </p>
                  {settings.suggested && canUpdate ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={saving}
                      onClick={() => void submit(settings.suggested)}
                    >
                      {t(`${K}.UseSuggestion`, {
                        source: label(settings.suggested),
                      })}
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : null}

            {settings.detected.length > 0 ? (
              <p className="flex items-start gap-2 text-sm text-ink-muted">
                <Info aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                {t(`${K}.Detected`, {
                  sources: settings.detected.map(label).join(', '),
                })}
              </p>
            ) : null}

            <EventDataSourceOptions
              name="event-data-source"
              legend={t(`${K}.Legend`)}
              value={current}
              onChange={setSelected}
              disabled={!canUpdate || saving}
              label={label}
              unavailable={source =>
                source === 'ORIS' && !settings.orisLinked
                  ? 'NOT_LINKED'
                  : // Data from another system lock the source (ADR 0022).
                    source !== settings.source &&
                      !settings.allowed.includes(source)
                    ? 'LOCKED'
                    : null
              }
              hint={(source, reason) =>
                reason === 'NOT_LINKED'
                  ? t(`${K}.OrisNotLinked`)
                  : reason === 'LOCKED'
                    ? t(`${K}.Locked`)
                    : t(`${K}.Hint.${source}`)
              }
            />

            {current ? <EventDataSourceExplanation source={current} /> : null}

            <p className="flex items-start gap-2 text-xs text-ink-muted">
              <Lock aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {t(`${K}.LockHint`)}
            </p>
            {failure ? (
              <ApiErrorAlert error={failure} title={t(`${K}.SaveFailed`)} />
            ) : null}
            {canUpdate ? (
              <Button
                type="submit"
                disabled={
                  saving || current === null || current === settings.source
                }
              >
                {saving ? (
                  <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
                ) : null}
                {t('Pages.Organizer.Common.Save')}
              </Button>
            ) : (
              <p className="text-xs text-ink-muted">{t(`${K}.ReadOnly`)}</p>
            )}
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}
