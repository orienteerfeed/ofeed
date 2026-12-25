import { sourceCapabilities, type SourceCapabilities } from '@repo/event-core';
import type { EventDataSourceValue } from '@repo/shared';
import { Check, Minus } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

export const DATA_SOURCE_I18N = 'Pages.Event.DataSource';

/**
 * Capabilities listed to the organizer, in this order. The flags come from
 * `sourceCapabilities`, the same policy the server enforces, so the text
 * cannot promise an operation the API refuses.
 */
type ListedCapability = Extract<
  keyof SourceCapabilities,
  | 'ownsEntries'
  | 'manageClassesInOfeed'
  | 'manageCoursesInOfeed'
  | 'ofeedTimingResults'
  | 'orisSync'
  | 'manualCompetitionUpload'
  | 'publishLiveResults'
>;

const LISTED: readonly ListedCapability[] = [
  'ownsEntries',
  'manageClassesInOfeed',
  'manageCoursesInOfeed',
  'ofeedTimingResults',
  'orisSync',
  'manualCompetitionUpload',
  'publishLiveResults',
];

export interface EventDataSourceExplanationProps {
  source: EventDataSourceValue;
  /** Heading level inside the surrounding page. */
  headingLevel?: 'h3' | 'h4';
}

/**
 * "What does this mean for your event?": who keeps the competition data, how
 * they reach OFeed, and, on request, what is available in OFeed.
 */
export function EventDataSourceExplanation({
  source,
  headingLevel: Heading = 'h3',
}: EventDataSourceExplanationProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const capabilities = sourceCapabilities(source);
  const K = `${DATA_SOURCE_I18N}.Explain`;
  const available = LISTED.filter(key => capabilities[key] === true);
  const unavailable = LISTED.filter(key => capabilities[key] === false);

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-3 rounded-md border border-line bg-sunk p-4 text-sm"
    >
      <Heading id={headingId} className="font-semibold">
        {t(`${K}.Title`)}
      </Heading>
      <p>{t(`${K}.${source}.Summary`)}</p>
      <ul className="space-y-1 text-ink-muted">
        <li>{t(`${K}.${source}.ManagedIn`)}</li>
        <li>{t(`${K}.${source}.DataArrive`)}</li>
        <li>{t(`${K}.${source}.UseCase`)}</li>
      </ul>
      <details className="group">
        <summary className="cursor-pointer text-sm font-medium text-primary underline-offset-4 hover:underline">
          {t(`${K}.MoreDetails`)}
        </summary>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <p className="mb-1 font-medium">{t(`${K}.AvailableTitle`)}</p>
            <ul className="space-y-1">
              {available.map(key => (
                <li key={key} className="flex items-start gap-2">
                  <Check
                    aria-hidden
                    className="mt-0.5 h-4 w-4 shrink-0 text-success"
                  />
                  {t(`${DATA_SOURCE_I18N}.Capability.${key}`)}
                </li>
              ))}
              <li className="flex items-start gap-2">
                <Check
                  aria-hidden
                  className="mt-0.5 h-4 w-4 shrink-0 text-success"
                />
                {t(`${DATA_SOURCE_I18N}.Capability.presentation`)}
              </li>
            </ul>
          </div>
          {unavailable.length > 0 ? (
            <div>
              <p className="mb-1 font-medium">{t(`${K}.UnavailableTitle`)}</p>
              <ul className="space-y-1 text-ink-muted">
                {unavailable.map(key => (
                  <li key={key} className="flex items-start gap-2">
                    <Minus aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                    {t(`${DATA_SOURCE_I18N}.Capability.${key}`)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </details>
    </section>
  );
}
