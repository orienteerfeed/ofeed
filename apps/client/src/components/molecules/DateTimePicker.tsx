import {
  PickerTrigger,
  pickerPopoverClass,
} from '@/components/atoms/PickerTrigger';
import {
  HOURS,
  SIXTY,
  TimeColumn,
  TimePickerInput,
} from '@/components/atoms/TimePickerInput';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  joinDateTimeValue,
  parseBound,
  parseDateValue,
  parseTimeValue,
  splitDateTimeValue,
  toDateValue,
  toTimeValue,
} from '@/lib/date-picker';
import { format } from 'date-fns';
import { CalendarClock } from 'lucide-react';
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  DatePickerCalendar,
  useDateFnsLocale,
  type PickerFieldProps,
} from './DatePicker';

export type DateTimePickerProps = PickerFieldProps;

/** Value "YYYY-MM-DDTHH:mm": calendar on top, typed time below, one popover. */
export const DateTimePicker = React.forwardRef<
  HTMLButtonElement,
  DateTimePickerProps
>(
  (
    {
      value,
      onValueChange,
      min,
      max,
      disabled,
      required,
      id,
      name,
      placeholder,
      className,
      clearable,
      onBlur,
      ...aria
    },
    ref
  ) => {
    const { t } = useTranslation();
    const locale = useDateFnsLocale();
    const [open, setOpen] = React.useState(false);
    // The popover close already reported the blur; skip the echo when the
    // restored trigger focus is lost again.
    const closedRef = React.useRef(false);
    const changeOpen = (next: boolean): void => {
      closedRef.current = !next;
      setOpen(next);
      if (!next) onBlur?.();
    };
    const { date, time } = splitDateTimeValue(value);
    const selected = parseDateValue(date);
    const timeParts = parseTimeValue(time);
    const display = selected
      ? `${format(selected, 'PP', { locale })} ${time || '00:00'}`
      : undefined;

    const emit = (nextDate: string, nextTime: string): void => {
      onValueChange?.(joinDateTimeValue(nextDate, nextTime));
    };

    const pickTime = (patch: { hours?: number; minutes?: number }): void => {
      const base = timeParts ?? { hours: 0, minutes: 0, seconds: 0 };
      emit(
        date || toDateValue(new Date()),
        toTimeValue({ ...base, ...patch, seconds: 0 }, false)
      );
    };

    const setNow = (): void => {
      const now = new Date();
      emit(
        toDateValue(now),
        toTimeValue(
          { hours: now.getHours(), minutes: now.getMinutes(), seconds: 0 },
          false
        )
      );
      changeOpen(false);
    };

    return (
      <Popover modal open={open} onOpenChange={changeOpen}>
        <PopoverTrigger asChild>
          <PickerTrigger
            ref={ref}
            id={id}
            icon={CalendarClock}
            disabled={disabled}
            aria-required={required || undefined}
            display={display}
            placeholder={
              placeholder ?? t('Components.DatePicker.PlaceholderDateTime')
            }
            onBlur={() => {
              if (!open && !closedRef.current) onBlur?.();
            }}
            className={className}
            {...aria}
          />
        </PopoverTrigger>
        {name ? <input type="hidden" name={name} value={value ?? ''} /> : null}
        <PopoverContent align="start" className={pickerPopoverClass}>
          <div className="flex flex-col gap-3 sm:flex-row sm:gap-4">
            <DatePickerCalendar
              selected={selected}
              onSelect={picked =>
                emit(
                  toDateValue(picked),
                  timeParts ? toTimeValue(timeParts, false) : '00:00'
                )
              }
              min={parseBound(min)}
              max={parseBound(max)}
            />
            <div className="flex gap-3 border-t border-line pt-3 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
              <TimeColumn
                label={t('Components.DatePicker.Hours')}
                values={HOURS}
                selected={timeParts?.hours}
                className="max-h-40 sm:max-h-64"
                onPick={hours => pickTime({ hours })}
              />
              <TimeColumn
                label={t('Components.DatePicker.Minutes')}
                values={SIXTY}
                selected={timeParts?.minutes}
                className="max-h-40 sm:max-h-64"
                onPick={minutes => pickTime({ minutes })}
              />
            </div>
          </div>
          <div className="mt-3 flex items-center gap-3 border-t border-line pt-3">
            <span className="text-xs font-bold uppercase tracking-wide text-ink-muted">
              {t('Components.DatePicker.Time')}
            </span>
            <TimePickerInput
              popover={false}
              aria-label={t('Components.DatePicker.Time')}
              value={timeParts ? toTimeValue(timeParts, false) : ''}
              onValueChange={nextTime =>
                emit(date || toDateValue(new Date()), nextTime)
              }
              className="h-10 flex-1"
            />
          </div>
          <div className="mt-3 flex items-center justify-between">
            {clearable && value ? (
              <button
                type="button"
                className="text-sm text-ink-muted hover:text-ink"
                onClick={() => {
                  onValueChange?.('');
                  changeOpen(false);
                }}
              >
                {t('Components.DatePicker.Clear')}
              </button>
            ) : (
              <button
                type="button"
                className="text-sm text-ink-muted hover:text-ink"
                onClick={setNow}
              >
                {t('Components.DatePicker.Now')}
              </button>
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
DateTimePicker.displayName = 'DateTimePicker';
