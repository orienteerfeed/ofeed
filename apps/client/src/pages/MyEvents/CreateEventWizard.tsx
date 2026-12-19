import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ENDPOINTS } from '@/lib/api/endpoints';
import { cn } from '@/lib/utils';
import { EventForm } from '@/pages/Event/Settings/EventForm';
import {
  draftLinksOris,
  type EventCreateDraft,
} from '@/pages/Event/Settings/event-form.submit';
import {
  DATA_SOURCE_I18N,
  EventDataSourceExplanation,
} from '@/pages/Event/Settings/data-source/EventDataSourceExplanation';
import { EventDataSourceOptions } from '@/pages/Event/Settings/data-source/EventDataSourceOptions';
import { useRequest } from '@/hooks/useRequest';
import { toast } from '@/utils/toast';
import type { EventDataSourceValue } from '@repo/shared';
import { useNavigate } from '@tanstack/react-router';
import type { TFunction } from 'i18next';
import { AlertCircle, ArrowLeft, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

const K = 'Pages.Event.CreateWizard';

type Step = 1 | 2;

function newRequestKey(): string {
  // One key per wizard session: a retry after a lost response replays the
  // stored response instead of creating a second event (ADR 0005).
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function StepIndicator({ t, step }: { t: TFunction; step: Step }) {
  const steps: { id: Step; label: string }[] = [
    { id: 1, label: t(`${K}.Steps.General`) },
    { id: 2, label: t(`${K}.Steps.DataSource`) },
  ];
  return (
    <ol
      aria-label={t(`${K}.Steps.Label`)}
      className="flex flex-wrap items-center gap-2 text-sm"
    >
      {steps.map((item, index) => {
        const current = item.id === step;
        const done = item.id < step;
        return (
          <li
            key={item.id}
            aria-current={current ? 'step' : undefined}
            className="flex items-center gap-2"
          >
            <span
              aria-hidden
              className={cn(
                'flex h-6 w-6 items-center justify-center rounded-full border text-xs font-semibold tabular-nums',
                current && 'border-primary bg-primary text-primary-foreground',
                done && 'border-primary text-primary',
                !current && !done && 'border-line text-ink-muted'
              )}
            >
              {item.id}
            </span>
            <span className={cn(current ? 'font-medium' : 'text-ink-muted')}>
              <span className="sr-only">
                {t(`${K}.Steps.Position`, { current: item.id, total: 2 })}{' '}
              </span>
              {item.label}
            </span>
            {index < steps.length - 1 ? (
              <span aria-hidden className="mx-1 h-px w-6 bg-line" />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

export interface CreateEventWizardProps {
  t: TFunction;
  onCancel: () => void;
  /** Called once the event exists, before navigating to it. */
  onCreated?: (eventId: string) => void;
}

/**
 * Two-step event creation: the existing general information form, then the
 * explicit choice of the system that owns the competition data (ADR 0022).
 * Importing details from ORIS or Eventor never chooses the source.
 */
export function CreateEventWizard({
  t,
  onCancel,
  onCreated,
}: CreateEventWizardProps) {
  const navigate = useNavigate();
  const createRequest = useRequest();
  const imageRequest = useRequest();
  const [step, setStep] = useState<Step>(1);
  const [draft, setDraft] = useState<EventCreateDraft | null>(null);
  const [source, setSource] = useState<EventDataSourceValue | null>(null);
  const [creating, setCreating] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const requestKey = useRef(newRequestKey());
  const createdEventId = useRef<string | null>(null);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const orisLinked = draftLinksOris(draft);

  useEffect(() => {
    // Move focus to the new step so keyboard and screen reader users follow it.
    if (step === 2) stepHeading.current?.focus();
  }, [step]);

  useEffect(() => {
    // ORIS needs the ORIS event link of step 1; drop a choice it no longer allows.
    if (source === 'ORIS' && !orisLinked) setSource(null);
  }, [orisLinked, source]);

  const goBack = () => {
    setFailure(null);
    setFormKey(key => key + 1);
    setStep(1);
  };

  const uploadImage = async (eventId: string, file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    let uploaded = false;
    await imageRequest.request(ENDPOINTS.uploadEventImage(eventId), {
      method: 'POST',
      body: formData,
      onSuccess: () => {
        uploaded = true;
      },
    });
    if (!uploaded) {
      // The event exists; the image can be added in the settings later.
      toast({
        title: t(`${K}.ImageFailed.Title`),
        description: t(`${K}.ImageFailed.Description`),
        variant: 'warning',
      });
    }
  };

  const create = async () => {
    if (!draft || !source || creating) return;
    setCreating(true);
    setFailure(null);
    try {
      let eventId = createdEventId.current;
      if (!eventId) {
        await createRequest.request(ENDPOINTS.events(), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': requestKey.current,
          },
          body: JSON.stringify({ ...draft.payload, dataSource: source }),
          onSuccess: (response: unknown) => {
            const data = response as { data?: { id?: string } } | null;
            eventId = data?.data?.id ?? null;
          },
          onError: (message: string) => setFailure(message),
        });
      }
      if (!eventId) return;
      createdEventId.current = eventId;
      if (draft.imageFile) await uploadImage(eventId, draft.imageFile);
      toast({
        title: t('Operations.Success', { ns: 'common' }),
        description: t('Pages.Event.Form.Toast.CreateSuccess'),
        variant: 'default',
      });
      onCreated?.(eventId);
      void navigate({
        to: '/events/$eventId/manage',
        params: { eventId },
        search: { created: true },
      });
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-5">
      <StepIndicator t={t} step={step} />
      <p aria-live="polite" className="sr-only">
        {t(`${K}.Steps.Announce`, {
          current: step,
          total: 2,
          name:
            step === 1 ? t(`${K}.Steps.General`) : t(`${K}.Steps.DataSource`),
        })}
      </p>

      {step === 1 ? (
        <EventForm
          key={formKey}
          t={t}
          initialData={
            draft?.payload.externalSource && draft.payload.externalEventId
              ? {
                  externalSource: draft.payload.externalSource,
                  externalEventId: draft.payload.externalEventId,
                }
              : null
          }
          {...(draft ? { draftValues: draft.values } : {})}
          draftImageFile={draft?.imageFile ?? null}
          onContinue={next => {
            setDraft(next);
            setStep(2);
          }}
          renderSubmitButton={({ isSubmitting, canSubmit }) => (
            <div className="flex justify-end gap-2 pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={onCancel}
                disabled={isSubmitting}
              >
                {t('Operations.Cancel', { ns: 'common' })}
              </Button>
              <Button
                type="submit"
                disabled={!canSubmit || isSubmitting}
                className="min-w-24"
              >
                {t(`${K}.Continue`)}
              </Button>
            </div>
          )}
        />
      ) : (
        <form
          className="space-y-4"
          aria-labelledby="create-event-source-heading"
          onSubmit={event => {
            event.preventDefault();
            void create();
          }}
        >
          <div className="space-y-1">
            <h3
              id="create-event-source-heading"
              ref={stepHeading}
              tabIndex={-1}
              className="text-lg font-semibold outline-none"
            >
              {t(`${K}.SourceQuestion`)}
            </h3>
            <p className="text-sm text-ink-muted">{t(`${K}.SourceIntro`)}</p>
          </div>

          <EventDataSourceOptions
            name="create-event-source"
            legend={t(`${K}.SourceQuestion`)}
            legendHidden
            value={source}
            onChange={setSource}
            disabled={creating}
            label={item => t(`Pages.Event.Settings.DataSource.Source.${item}`)}
            unavailable={item =>
              item === 'ORIS' && !orisLinked ? 'NOT_LINKED' : null
            }
            hint={(item, reason) =>
              reason === 'NOT_LINKED'
                ? t(`${K}.OrisNotLinked`)
                : t(`${DATA_SOURCE_I18N}.Option.${item}`)
            }
          />

          {!orisLinked ? (
            <Button
              type="button"
              variant="link"
              className="h-auto px-0"
              onClick={goBack}
            >
              {t(`${K}.LinkOris`)}
            </Button>
          ) : null}

          {source ? (
            <EventDataSourceExplanation source={source} headingLevel="h4" />
          ) : (
            <p className="text-sm text-ink-muted">{t(`${K}.ChooseHint`)}</p>
          )}

          {failure ? (
            <Alert variant="destructive">
              <AlertCircle aria-hidden />
              <AlertTitle>{t(`${K}.Failed`)}</AlertTitle>
              <AlertDescription>{failure}</AlertDescription>
            </Alert>
          ) : null}

          <div className="flex flex-wrap justify-between gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={goBack}
              disabled={creating}
            >
              <ArrowLeft aria-hidden className="h-4 w-4" />
              {t(`${K}.Back`)}
            </Button>
            <Button
              type="submit"
              disabled={!source || creating}
              className="min-w-32"
            >
              {creating ? (
                <>
                  <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
                  {t('Operations.Submitting', { ns: 'common' })}
                </>
              ) : (
                t(`${K}.Create`)
              )}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
