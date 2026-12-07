import {
  PickerTrigger,
  pickerPopoverClass,
} from '@/components/atoms/PickerTrigger';
import { Calendar } from '@/components/ui/calendar';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { getDateFnsLocale } from '@/lib/date';
import { parseBound, parseDateValue, toDateValue } from '@/lib/date-picker';
import { cn } from '@/lib/utils';
import { format, isAfter, isBefore, startOfDay, startOfMonth } from 'date-fns';
import { CalendarIcon } from 'lucide-react';
import * as React from 'react';
import { useTranslation } from 'react-i18next';

export interface PickerFieldProps {
  /** Empty string means no value. */
  value?: string | undefined;
  onValueChange?: ((value: string) => void) | undefined;
  min?: string | undefined;
  max?: string | undefined;
  disabled?: boolean | undefined;
  required?: boolean | undefined;
  id?: string | undefined;
  name?: string | undefined;
  placeholder?: string | undefined;
  className?: string | undefined;
  clearable?: boolean | undefined;
  onBlur?: (() => void) | undefined;
  'aria-invalid'?: boolean | 'true' | 'false' | undefined;
  'aria-describedby'?: string | undefined;
  'aria-label'?: string | undefined;
}

export type DatePickerProps = PickerFieldProps;

/** Active date-fns locale derived from the i18n language. */
export function useDateFnsLocale() {
  const { i18n } = useTranslation();
  return getDateFnsLocale(i18n?.resolvedLanguage ?? i18n?.language);
}

export interface DatePickerCalendarProps {
  selected: Date | undefined;
  onSelect: (date: Date) => void;
  min?: Date | undefined;
  max?: Date | undefined;
}

/** Single-day calendar styled for the Split tokens, with month/year dropdowns. */
export function DatePickerCalendar({
  selected,
  onSelect,
  min,
  max,
}: DatePickerCalendarProps): React.JSX.Element {
  const locale = useDateFnsLocale();
  const [month, setMonth] = React.useState<Date>(
    () => selected ?? min ?? new Date()
  );
  const lowest = [min ?? new Date(1900, 0, 1), selected, month].reduce<Date>(
    (acc, d) => (d && isBefore(d, acc) ? d : acc),
    new Date(8640000000000000)
  );
  const highest = [max ?? new Date(2100, 11, 31), selected, month].reduce<Date>(
    (acc, d) => (d && isAfter(d, acc) ? d : acc),
    new Date(-8640000000000000)
  );

  return (
    <Calendar
      mode="single"
      required
      autoFocus
      locale={locale}
      selected={selected}
      onSelect={date => onSelect(date)}
      month={month}
      onMonthChange={setMonth}
      captionLayout="dropdown"
      startMonth={startOfMonth(lowest)}
      endMonth={startOfMonth(highest)}
      disabled={[
        ...(min ? [{ before: min }] : []),
        ...(max ? [{ after: max }] : []),
      ]}
      formatters={{
        formatMonthDropdown: date => format(date, 'LLL', { locale }),
      }}
      classNames={{
        today:
          'rounded-lg ring-[1.5px] ring-inset ring-primary data-[selected=true]:ring-0',
        day: 'group/day relative aspect-square h-full w-full select-none p-0 text-center',
        disabled: 'text-muted-foreground opacity-45',
      }}
      className="p-0"
    />
  );
}

export const DatePicker = React.forwardRef<HTMLButtonElement, PickerFieldProps>(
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
    const selected = parseDateValue(value);
    const minDate = parseBound(min);
    const maxDate = parseBound(max);
    const today = startOfDay(new Date());
    const todayDisabled =
      (minDate !== undefined && isBefore(today, minDate)) ||
      (maxDate !== undefined && isAfter(today, maxDate));

    const choose = (date: Date): void => {
      onValueChange?.(toDateValue(date));
      changeOpen(false);
    };

    return (
      <Popover modal open={open} onOpenChange={changeOpen}>
        <PopoverTrigger asChild>
          <PickerTrigger
            ref={ref}
            id={id}
            icon={CalendarIcon}
            disabled={disabled}
            aria-required={required || undefined}
            display={selected ? format(selected, 'PP', { locale }) : undefined}
            placeholder={placeholder ?? t('Components.DatePicker.Placeholder')}
            onBlur={() => {
              if (!open && !closedRef.current) onBlur?.();
            }}
            className={className}
            {...aria}
          />
        </PopoverTrigger>
        {name ? <input type="hidden" name={name} value={value ?? ''} /> : null}
        <PopoverContent align="start" className={cn(pickerPopoverClass)}>
          <DatePickerCalendar
            selected={selected}
            onSelect={choose}
            min={minDate}
            max={maxDate}
          />
          <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
            {clearable && selected ? (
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
              <span />
            )}
            <button
              type="button"
              disabled={todayDisabled}
              className="text-sm font-bold text-primary disabled:opacity-40"
              onClick={() => choose(today)}
            >
              {t('Components.DatePicker.Today')}
            </button>
          </div>
        </PopoverContent>
      </Popover>
    );
  }
);
DatePicker.displayName = 'DatePicker';
