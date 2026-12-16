import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { cn } from '@/lib/utils';
import {
  EVENT_TIMING_SETTINGS,
  SET_EVENT_TIMING_PRECISION,
  type EventTimingSettingsData,
  type SetEventTimingPrecisionData,
} from '@/pages/Organizer/organizer.gql';
import {
  ApiErrorAlert,
  SectionLoading,
} from '@/pages/Organizer/OrganizerParts';
import { useOrganizerLabels } from '@/pages/Organizer/useOrganizerLabels';
import { toast } from '@/utils/toast';
import { useMutation, useQuery } from '@apollo/client/react';
import { timingPrecisionSchema, type TimingPrecision } from '@repo/shared';
import { Info, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

const PRECISIONS: readonly TimingPrecision[] = timingPrecisionSchema.options;

export interface EventTimingPrecisionCardProps {
  eventId: string;
  canUpdate: boolean;
}

/**
 * Resolution of official result times. Only precisions allowed by the event
 * ruleset are selectable; raw readouts keep millisecond resolution, so a
 * change re-derives results without data loss.
 */
export function EventTimingPrecisionCard({
  eventId,
  canUpdate,
}: EventTimingPrecisionCardProps) {
  const { t } = useTranslation();
  const labels = useOrganizerLabels();
  const [selected, setSelected] = useState<TimingPrecision | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const { data, loading, error } = useQuery<EventTimingSettingsData>(
    EVENT_TIMING_SETTINGS,
    { variables: { eventId } }
  );
  const [save, { loading: saving }] = useMutation<SetEventTimingPrecisionData>(
    SET_EVENT_TIMING_PRECISION,
    {
      // The settings object has no `id`, so write the result back explicitly.
      update: (cache, result) => {
        const updated = result.data?.setEventTimingPrecision;
        if (!updated) return;
        cache.writeQuery<EventTimingSettingsData>({
          query: EVENT_TIMING_SETTINGS,
          variables: { eventId },
          data: { eventTimingSettings: updated },
        });
      },
    }
  );

  const settings = data?.eventTimingSettings;
  const current = selected ?? settings?.precision ?? null;
  const restricted =
    settings !== undefined &&
    settings.allowedPrecisions.length < PRECISIONS.length;
  const secondsOnly =
    settings !== undefined &&
    settings.allowedPrecisions.length === 1 &&
    settings.allowedPrecisions[0] === 'SECONDS';

  const submit = async () => {
    if (!current || !settings || current === settings.precision) return;
    setFailure(null);
    try {
      await save({ variables: { eventId, precision: current } });
      setSelected(null);
      toast({
        title: t('Pages.Event.Settings.Timing.Saved'),
        variant: 'success',
      });
    } catch (saveError: unknown) {
      setFailure(saveError);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Pages.Event.Settings.Timing.Title')}</CardTitle>
        <CardDescription>
          {t('Pages.Event.Settings.Timing.Description')}
        </CardDescription>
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
              void submit();
            }}
          >
            <fieldset className="space-y-2" disabled={!canUpdate || saving}>
              <legend className="mb-1 text-sm font-medium">
                {t('Pages.Event.Settings.Timing.Legend')}
              </legend>
              {PRECISIONS.map(precision => {
                const allowed = settings.allowedPrecisions.includes(precision);
                const id = `timing-precision-${precision}`;
                return (
                  <div
                    key={precision}
                    className={cn(
                      'flex items-start gap-3 rounded-md border border-line p-3',
                      !allowed && 'opacity-60'
                    )}
                  >
                    <input
                      id={id}
                      type="radio"
                      name="timing-precision"
                      value={precision}
                      className="mt-1 h-4 w-4 accent-primary"
                      checked={current === precision}
                      disabled={!allowed}
                      aria-describedby={`${id}-hint`}
                      onChange={() => setSelected(precision)}
                    />
                    <label htmlFor={id} className="min-w-0 text-sm">
                      <span className="block font-medium">
                        {labels.precision(precision)}
                      </span>
                      <span
                        id={`${id}-hint`}
                        className="block text-xs text-ink-muted"
                      >
                        {allowed
                          ? t(`Pages.Event.Settings.Timing.Hint.${precision}`)
                          : t('Pages.Event.Settings.Timing.NotAllowed')}
                      </span>
                    </label>
                  </div>
                );
              })}
            </fieldset>
            {restricted ? (
              <p className="flex items-start gap-2 text-sm text-ink-muted">
                <Info aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                {secondsOnly
                  ? t('Pages.Event.Settings.Timing.SecondsOnly', {
                      ruleset: [settings.rulesetId, settings.rulesetVersion]
                        .filter(Boolean)
                        .join(' '),
                    })
                  : t('Pages.Event.Settings.Timing.Restricted')}
              </p>
            ) : null}
            {failure ? <ApiErrorAlert error={failure} /> : null}
            {canUpdate ? (
              <Button
                type="submit"
                disabled={saving || current === settings.precision}
              >
                {saving ? (
                  <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
                ) : null}
                {t('Pages.Organizer.Common.Save')}
              </Button>
            ) : (
              <p className="text-xs text-ink-muted">
                {t('Pages.Event.Settings.Timing.ReadOnly')}
              </p>
            )}
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}
