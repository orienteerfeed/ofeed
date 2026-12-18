import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  normalizeTypedTime,
  parseTimeValue,
  stepUsesSeconds,
  toTimeValue,
  type TimeParts,
} from '@/lib/date-picker';
import { cn } from '@/lib/utils';
import { Clock3 } from 'lucide-react';
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { pickerPopoverClass, pickerWrapperClass } from './PickerTrigger';

export interface TimePickerInputProps {
  /** "HH:mm", or "HH:mm:ss" when `step` < 60. Empty string means no value. */
  value?: string | undefined;
  onValueChange?: ((value: string) => void) | undefined;
  /** Hours before `min` / after `max` are disabled in the list. */
  min?: string | number | undefined;
  max?: string | number | undefined;
  /** Native semantics: step < 60 enables the seconds segment. */
  step?: string | number | undefined;
  disabled?: boolean | undefined;
  required?: boolean | undefined;
  readOnly?: boolean | undefined;
  id?: string | undefined;
  name?: string | undefined;
  placeholder?: string | undefined;
  autoFocus?: boolean | undefined;
  className?: string | undefined;
  /** Adds a Clear action to the popover. */
  clearable?: boolean | undefined;
  /** Hide the list popover and keep the typed field only. */
  popover?: boolean | undefined;
  onBlur?: (() => void) | undefined;
  'aria-invalid'?: boolean | 'true' | 'false' | undefined;
  'aria-describedby'?: string | undefined;
  'aria-label'?: string | undefined;
  'aria-labelledby'?: string | undefined;
}

type Segment = 0 | 1 | 2;

const SEGMENT_KEYS = ['hours', 'minutes', 'seconds'] as const;
export const HOURS = Array.from({ length: 24 }, (_, i) => i);
export const SIXTY = Array.from({ length: 60 }, (_, i) => i);

function toDisplay(value: string | undefined, withSeconds: boolean): string {
  const parts = parseTimeValue(value);
  return parts ? toTimeValue(parts, withSeconds) : '';
}

/** Masks typed text to HH:mm[:ss]; a typed colon keeps one-digit groups. */
export function maskTimeInput(raw: string, withSeconds: boolean): string {
  const maxGroups = withSeconds ? 3 : 2;
  if (raw.includes(':')) {
    return raw
      .split(':')
      .slice(0, maxGroups)
      .map(group => group.replace(/\D/g, '').slice(0, 2))
      .join(':');
  }
  let digits = raw.replace(/\D/g, '');
  // A first digit above 2 can only be a single-digit hour: "9" -> "09".
  if (digits[0] !== undefined && digits[0] > '2') digits = `0${digits}`;
  digits = digits.slice(0, maxGroups * 2);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 6)]
    .filter(Boolean)
    .join(':');
}

function segmentAt(position: number): Segment {
  if (position <= 2) return 0;
  if (position <= 5) return 1;
  return 2;
}

function segmentRange(segment: Segment): [number, number] {
  return [segment * 3, segment * 3 + 2];
}

function withSegment(
  base: TimeParts,
  segment: Segment,
  update: (current: number, size: number) => number
): TimeParts {
  const key = SEGMENT_KEYS[segment];
  const size = segment === 0 ? 24 : 60;
  return { ...base, [key]: ((update(base[key], size) % size) + size) % size };
}

export function TimeColumn({
  label,
  values,
  selected,
  isDisabled,
  onPick,
  className,
}: {
  label: string;
  className?: string;
  values: number[];
  selected: number | undefined;
  isDisabled?: (value: number) => boolean;
  onPick: (value: number) => void;
}): React.JSX.Element {
  const listRef = React.useRef<HTMLDivElement>(null);
  const enabled = values.filter(value => !isDisabled?.(value));
  const [lastFocused, setLastFocused] = React.useState<number>();
  const tabStop =
    lastFocused !== undefined && enabled.includes(lastFocused)
      ? lastFocused
      : selected !== undefined && enabled.includes(selected)
        ? selected
        : enabled[0];
  const navigate = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const focused = Number(
      (event.target as HTMLElement).getAttribute('data-time-option')
    );
    const index = enabled.indexOf(focused);
    if (index < 0) return;
    let next: number | undefined;
    switch (event.key) {
      case 'ArrowDown':
        next = enabled[Math.min(index + 1, enabled.length - 1)];
        break;
      case 'ArrowUp':
        next = enabled[Math.max(index - 1, 0)];
        break;
      case 'Home':
        next = enabled[0];
        break;
      case 'End':
        next = enabled[enabled.length - 1];
        break;
      default:
        return;
    }
    event.preventDefault();
    listRef.current
      ?.querySelector<HTMLButtonElement>(`[data-time-option="${next}"]`)
      ?.focus();
  };
  React.useEffect(() => {
    const list = listRef.current;
    const active = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (list && active) {
      list.scrollTop =
        active.offsetTop - list.clientHeight / 2 + active.clientHeight / 2;
    }
  }, []);
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[11px] font-bold uppercase tracking-wide text-ink-muted">
        {label}
      </span>
      <div
        ref={listRef}
        role="listbox"
        aria-label={label}
        onKeyDown={navigate}
        className={cn(
          'flex max-h-56 w-16 flex-col gap-0.5 overflow-y-auto pr-1',
          className
        )}
      >
        {values.map(value => (
          <button
            key={value}
            type="button"
            role="option"
            aria-selected={selected === value}
            data-time-option={value}
            tabIndex={value === tabStop ? 0 : -1}
            onFocus={() => setLastFocused(value)}
            disabled={isDisabled?.(value) ?? false}
            onClick={() => onPick(value)}
            className={cn(
              'h-9 shrink-0 rounded-lg text-sm tabular-nums transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40',
              selected === value &&
                'bg-primary text-primary-foreground hover:bg-primary'
            )}
          >
            {value.toString().padStart(2, '0')}
          </button>
        ))}
      </div>
    </div>
  );
}

export const TimePickerInput = React.forwardRef<
  HTMLInputElement,
  TimePickerInputProps
>(
  (
    {
      value,
      onValueChange,
      min,
      max,
      step = 60,
      disabled,
      required,
      readOnly,
      id,
      name,
      placeholder,
      autoFocus,
      className,
      clearable,
      popover = true,
      onBlur,
      ...aria
    },
    forwardedRef
  ) => {
    const { t } = useTranslation();
    const withSeconds = stepUsesSeconds(step);
    const inputRef = React.useRef<HTMLInputElement | null>(null);
    const wrapperRef = React.useRef<HTMLDivElement>(null);
    const [open, setOpen] = React.useState(false);
    const changeOpen = (next: boolean): void => {
      setOpen(next);
      if (!next) onBlur?.();
    };
    const [draft, setDraft] = React.useState(() =>
      toDisplay(value, withSeconds)
    );

    React.useEffect(() => {
      setDraft(toDisplay(value, withSeconds));
    }, [value, withSeconds]);

    const setRefs = (node: HTMLInputElement | null): void => {
      inputRef.current = node;
      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    };

    const emit = (next: string): void => {
      if (next !== (value ?? '')) onValueChange?.(next);
    };

    const current: TimeParts = parseTimeValue(value) ?? {
      hours: 0,
      minutes: 0,
      seconds: 0,
    };
    const hasValue = parseTimeValue(value) !== undefined;
    const minHour = parseTimeValue(min === undefined ? undefined : String(min));
    const maxHour = parseTimeValue(max === undefined ? undefined : String(max));
    const expectedLength = withSeconds ? 8 : 5;

    const handleChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
      const masked = maskTimeInput(event.target.value, withSeconds);
      setDraft(masked);
      if (masked === '') {
        emit('');
        return;
      }
      if (masked.length === expectedLength) {
        const normalized = normalizeTypedTime(masked, withSeconds);
        if (normalized) emit(normalized);
      }
    };

    const commit = (): void => {
      if (draft.trim() === '') {
        emit('');
        return;
      }
      const normalized = normalizeTypedTime(draft, withSeconds);
      if (normalized) {
        setDraft(normalized);
        emit(normalized);
      } else {
        setDraft(toDisplay(value, withSeconds));
      }
    };

    const pendingSelection = React.useRef<[number, number] | null>(null);
    React.useLayoutEffect(() => {
      const range = pendingSelection.current;
      if (range && inputRef.current) {
        inputRef.current.setSelectionRange(range[0], range[1]);
        pendingSelection.current = null;
      }
    });

    const handleKeyDown = (
      event: React.KeyboardEvent<HTMLInputElement>
    ): void => {
      if (event.key === 'Enter') {
        commit();
        return;
      }
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      if (readOnly) return;
      const base =
        parseTimeValue(normalizeTypedTime(draft, withSeconds)) ?? current;
      const segment = segmentAt(event.currentTarget.selectionStart ?? 0);
      const delta = event.key === 'ArrowUp' ? 1 : -1;
      const next = toTimeValue(
        withSegment(
          base,
          withSeconds ? segment : (Math.min(segment, 1) as Segment),
          currentValue => currentValue + delta
        ),
        withSeconds
      );
      pendingSelection.current = segmentRange(segment);
      setDraft(next);
      emit(next);
    };

    const handleInputBlur = (
      event: React.FocusEvent<HTMLInputElement>
    ): void => {
      commit();
      const next = event.relatedTarget;
      if (
        !open &&
        !(next instanceof Node && wrapperRef.current?.contains(next))
      ) {
        onBlur?.();
      }
    };

    const pick = (segment: Segment, picked: number): void => {
      const key = SEGMENT_KEYS[segment];
      emit(toTimeValue({ ...current, [key]: picked }, withSeconds));
    };

    const field = (
      <div ref={wrapperRef} className={cn(pickerWrapperClass, className)}>
        <input
          ref={setRefs}
          id={id}
          name={name}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          autoFocus={autoFocus}
          disabled={disabled}
          readOnly={readOnly}
          required={required}
          placeholder={placeholder ?? (withSeconds ? 'HH:mm:ss' : 'HH:mm')}
          value={draft}
          maxLength={expectedLength}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onBlur={handleInputBlur}
          className="h-full min-w-0 flex-1 bg-transparent tabular-nums outline-none placeholder:text-ink-muted disabled:cursor-not-allowed"
          {...aria}
        />
        {popover && (
          <PopoverTrigger asChild>
            <button
              type="button"
              disabled={disabled || readOnly}
              aria-label={t('Components.DatePicker.OpenTime')}
              className="-mr-1 flex size-8 shrink-0 items-center justify-center rounded-md text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Clock3 aria-hidden="true" className="size-[18px]" />
            </button>
          </PopoverTrigger>
        )}
      </div>
    );

    if (!popover) return field;

    return (
      <Popover modal open={open} onOpenChange={changeOpen}>
        <PopoverAnchor asChild>{field}</PopoverAnchor>
        <PopoverContent align="start" className={pickerPopoverClass}>
          <div className="flex gap-4">
            <TimeColumn
              label={t('Components.DatePicker.Hours')}
              values={HOURS}
              selected={hasValue ? current.hours : undefined}
              isDisabled={hour =>
                (minHour !== undefined && hour < minHour.hours) ||
                (maxHour !== undefined && hour > maxHour.hours)
              }
              onPick={hour => pick(0, hour)}
            />
            <TimeColumn
              label={t('Components.DatePicker.Minutes')}
              values={SIXTY}
              selected={hasValue ? current.minutes : undefined}
              onPick={minute => pick(1, minute)}
            />
            {withSeconds && (
              <TimeColumn
                label={t('Components.DatePicker.Seconds')}
                values={SIXTY}
                selected={hasValue ? current.seconds : undefined}
                onPick={second => pick(2, second)}
              />
            )}
          </div>
          <p className="mt-3 text-xs text-ink-muted">
            {t('Components.DatePicker.TypeHint', {
              example: withSeconds ? '14:30:00' : '14:30',
            })}
          </p>
          <div className="mt-2 flex items-center justify-between">
            {clearable && hasValue ? (
              <button
                type="button"
                className="text-sm text-ink-muted hover:text-ink"
                onClick={() => {
                  emit('');
                  changeOpen(false);
                }}
              >
                {t('Components.DatePicker.Clear')}
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              className="text-sm font-bold text-primary"
              onClick={() => changeOpen(false)}
            >
              {t('Components.DatePicker.Done')}
            </button>
          </div>
        </PopoverContent>
      </Popover>
    );
  }
);

TimePickerInput.displayName = 'TimePickerInput';

export const TimePicker = TimePickerInput;
