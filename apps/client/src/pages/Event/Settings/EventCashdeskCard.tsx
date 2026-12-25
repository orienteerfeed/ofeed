import { useMutation, useQuery } from '@apollo/client/react';
import { useForm, useStore } from '@tanstack/react-form';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { minorToInput, parseMoneyToMinor } from '@/lib/office/money';
import {
  ApiErrorAlert,
  SectionLoading,
} from '@/pages/Organizer/OrganizerParts';
import { toast } from '@/utils/toast';

import {
  EVENT_CASHDESK_SETTINGS,
  SET_EVENT_CASHDESK_REFUND_LIMIT,
  type EventCashdeskSettings,
  type EventCashdeskSettingsData,
  type SetEventCashdeskRefundLimitData,
} from '../Office/useOfficeData';

export interface EventCashdeskCardProps {
  eventId: string;
  canUpdate: boolean;
}

/** How much a cash desk operator may return per entry. */
export function EventCashdeskCard({
  eventId,
  canUpdate,
}: EventCashdeskCardProps) {
  const { t } = useTranslation();
  const { data, loading, error } = useQuery<EventCashdeskSettingsData>(
    EVENT_CASHDESK_SETTINGS,
    { variables: { eventId } }
  );
  const settings = data?.eventCashdeskSettings;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Pages.Event.Settings.Cashdesk.Title')}</CardTitle>
        <CardDescription>
          {t('Pages.Event.Settings.Cashdesk.Description')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {settings ? (
          <RefundLimitForm
            key={settings.refundLimitMinor}
            settings={settings}
            canUpdate={canUpdate}
          />
        ) : loading ? (
          <SectionLoading label={t('Pages.Organizer.Loading')} />
        ) : (
          error && <ApiErrorAlert error={error} />
        )}
      </CardContent>
    </Card>
  );
}

/** Empty text means no limit is set, so operators return nothing. */
function parseLimit(text: string): number | null | undefined {
  if (!text.trim()) return null;
  const minor = parseMoneyToMinor(text);
  return minor === null || minor < 1 ? undefined : minor;
}

function RefundLimitForm({
  settings,
  canUpdate,
}: {
  settings: EventCashdeskSettings;
  canUpdate: boolean;
}) {
  const { t } = useTranslation();
  const { eventId, currency, refundLimitMinor } = settings;
  const [failure, setFailure] = useState<unknown>(null);
  const [save] = useMutation<SetEventCashdeskRefundLimitData>(
    SET_EVENT_CASHDESK_REFUND_LIMIT,
    {
      // The settings object has no `id`, so write the result back explicitly.
      update: (cache, result) => {
        const updated = result.data?.setEventCashdeskRefundLimit;
        if (!updated) return;
        cache.writeQuery<EventCashdeskSettingsData>({
          query: EVENT_CASHDESK_SETTINGS,
          variables: { eventId },
          data: { eventCashdeskSettings: updated },
        });
      },
    }
  );
  const form = useForm({
    defaultValues: {
      limit: refundLimitMinor === null ? '' : minorToInput(refundLimitMinor),
    },
    onSubmit: async ({ value }) => {
      const minor = parseLimit(value.limit);
      if (minor === undefined) return;
      setFailure(null);
      try {
        await save({ variables: { eventId, refundLimitMinor: minor } });
        toast({
          title: t('Pages.Event.Settings.Cashdesk.Saved'),
          variant: 'success',
        });
      } catch (cause: unknown) {
        setFailure(cause);
      }
    },
  });
  const limit = useStore(form.store, state => state.values.limit);
  const saving = useStore(form.store, state => state.isSubmitting);
  const parsed = parseLimit(limit);

  return (
    <form
      className="space-y-4"
      onSubmit={event => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <div className="grid max-w-sm gap-2">
        <Label htmlFor="cashdesk-refund-limit">
          {t('Pages.Event.Settings.Cashdesk.Limit', { currency })}
        </Label>
        <Input
          id="cashdesk-refund-limit"
          inputMode="decimal"
          autoComplete="off"
          value={limit}
          disabled={!canUpdate || saving}
          aria-invalid={parsed === undefined}
          aria-describedby="cashdesk-refund-limit-note"
          onChange={event => form.setFieldValue('limit', event.target.value)}
        />
        <p
          id="cashdesk-refund-limit-note"
          className={`text-sm ${parsed === undefined ? 'text-destructive' : 'text-muted-foreground'}`}
        >
          {parsed === undefined
            ? t('Pages.Office.InvalidAmount')
            : t('Pages.Event.Settings.Cashdesk.Hint')}
        </p>
      </div>
      {failure ? <ApiErrorAlert error={failure} /> : null}
      {canUpdate ? (
        <Button
          type="submit"
          disabled={
            saving || parsed === undefined || parsed === refundLimitMinor
          }
        >
          {saving && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
          {t('Pages.Organizer.Common.Save')}
        </Button>
      ) : (
        <p className="text-xs text-ink-muted">
          {t('Pages.Event.Settings.Cashdesk.ReadOnly')}
        </p>
      )}
    </form>
  );
}
