import { cn } from '@/lib/utils';
import { eventDataSourceSchema, type EventDataSourceValue } from '@repo/shared';
import { Lock } from 'lucide-react';
import type { ReactNode } from 'react';

export const EVENT_DATA_SOURCES: readonly EventDataSourceValue[] =
  eventDataSourceSchema.options;

/** Why a source cannot be chosen now. */
export type UnavailableReason = 'NOT_LINKED' | 'LOCKED';

export interface EventDataSourceOptionsProps {
  /** Unique per page; radio ids are derived from it. */
  name: string;
  legend: ReactNode;
  value: EventDataSourceValue | null;
  onChange: (source: EventDataSourceValue) => void;
  label: (source: EventDataSourceValue) => ReactNode;
  /** Text under the label, given the reason the option is unavailable. */
  hint: (
    source: EventDataSourceValue,
    unavailable: UnavailableReason | null
  ) => ReactNode;
  unavailable?: (source: EventDataSourceValue) => UnavailableReason | null;
  disabled?: boolean;
  /** Puts the legend out of sight when a heading already names the choice. */
  legendHidden?: boolean;
}

/**
 * The data source choice (ADR 0022) as a native radio group, so keyboard and
 * screen reader behavior come from the browser. Shared by the creation wizard
 * and the Data source settings tab.
 */
export function EventDataSourceOptions({
  name,
  legend,
  value,
  onChange,
  label,
  hint,
  unavailable = () => null,
  disabled = false,
  legendHidden = false,
}: EventDataSourceOptionsProps) {
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend
        className={cn('mb-1 text-sm font-medium', legendHidden && 'sr-only')}
      >
        {legend}
      </legend>
      {EVENT_DATA_SOURCES.map(source => {
        const reason = unavailable(source);
        const id = `${name}-${source}`;
        const checked = value === source;
        return (
          <div
            key={source}
            className={cn(
              'flex items-start gap-3 rounded-md border border-line p-3 transition-colors',
              checked && 'border-primary bg-primary/5',
              reason && 'opacity-60'
            )}
          >
            <input
              id={id}
              type="radio"
              name={name}
              value={source}
              className="mt-1 h-4 w-4 shrink-0 accent-primary"
              checked={checked}
              disabled={reason !== null}
              aria-describedby={`${id}-hint`}
              onChange={() => onChange(source)}
            />
            <label htmlFor={id} className="min-w-0 flex-1 text-sm">
              <span className="flex items-center gap-1.5 font-medium">
                {label(source)}
                {reason === 'LOCKED' ? (
                  <Lock aria-hidden className="h-3.5 w-3.5" />
                ) : null}
              </span>
              <span id={`${id}-hint`} className="block text-xs text-ink-muted">
                {hint(source, reason)}
              </span>
            </label>
          </div>
        );
      })}
    </fieldset>
  );
}
