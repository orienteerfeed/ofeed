import { PickerTrigger } from '@/components/atoms/PickerTrigger';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { parseMonthValue, toMonthValue } from '@/lib/date-picker';
import { cn } from '@/lib/utils';
import { format, setMonth, setYear, startOfMonth } from 'date-fns';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { useDateFnsLocale, type PickerFieldProps } from './DatePicker';

export type MonthPickerProps = PickerFieldProps;

const MONTHS = Array.from({ length: 12 }, (_, i) => i);

/** Value "YYYY-MM": month grid with year navigation. */
export const MonthPicker = React.forwardRef<
  HTMLButtonElement,
  MonthPickerProps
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
    const selected = parseMonthValue(value);
    const minMonth = parseMonthValue(min?.slice(0, 7));
    const maxMonth = parseMonthValue(max?.slice(0, 7));
    const [year, setViewYear] = React.useState(() =>
      (selected ?? new Date()).getFullYear()
    );
    const gridRef = React.useRef<HTMLDivElement>(null);

    React.useEffect(() => {
      if (open) setViewYear((selected ?? new Date()).getFullYear());
    }, [open]);

    const monthDate = (index: number): Date =>
      startOfMonth(setMonth(setYear(new Date(2000, 0, 1), year), index));

    const isDisabled = (date: Date): boolean =>
      (minMonth !== undefined && date < minMonth) ||
      (maxMonth !== undefined && date > maxMonth);

    const handleKeyDown = (
      event: React.KeyboardEvent<HTMLDivElement>
    ): void => {
      const delta: Record<string, number> = {
        ArrowLeft: -1,
        ArrowRight: 1,
        ArrowUp: -3,
        ArrowDown: 3,
      };
      const step = delta[event.key];
      if (step === undefined) return;
      const buttons = Array.from(
        gridRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []
      );
      const index = buttons.indexOf(
        document.activeElement as HTMLButtonElement
      );
      const target = buttons[index + step];
      if (index >= 0 && target) {
        event.preventDefault();
        target.focus();
      }
    };

    const now = new Date();

    return (
      <Popover modal open={open} onOpenChange={changeOpen}>
        <PopoverTrigger asChild>
          <PickerTrigger
            ref={ref}
            id={id}
            icon={CalendarDays}
            disabled={disabled}
            aria-required={required || undefined}
            display={
              selected ? format(selected, 'LLLL yyyy', { locale }) : undefined
            }
            placeholder={
              placeholder ?? t('Components.DatePicker.PlaceholderMonth')
            }
            onBlur={() => {
              if (!open && !closedRef.current) onBlur?.();
            }}
            className={className}
            {...aria}
          />
        </PopoverTrigger>
        {name ? <input type="hidden" name={name} value={value ?? ''} /> : null}
        <PopoverContent
          align="start"
          className="w-[280px] rounded-xl border border-line bg-raised p-4 text-ink shadow-lg"
        >
          <div className="mb-3 flex items-center justify-between">
            <button
              type="button"
              aria-label={t('Components.DatePicker.PreviousYear')}
              className="flex size-9 items-center justify-center rounded-lg hover:bg-surface"
              onClick={() => setViewYear(year - 1)}
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>
            <span
              className="text-[15px] font-bold tabular-nums"
              aria-live="polite"
            >
              {year}
            </span>
            <button
              type="button"
              aria-label={t('Components.DatePicker.NextYear')}
              className="flex size-9 items-center justify-center rounded-lg hover:bg-surface"
              onClick={() => setViewYear(year + 1)}
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          </div>
          <div
            ref={gridRef}
            role="group"
            className="grid grid-cols-3 gap-1"
            onKeyDown={handleKeyDown}
          >
            {MONTHS.map(index => {
              const date = monthDate(index);
              const isSelected =
                selected !== undefined &&
                selected.getFullYear() === year &&
                selected.getMonth() === index;
              const isCurrent =
                now.getFullYear() === year && now.getMonth() === index;
              return (
                <button
                  key={index}
                  type="button"
                  aria-pressed={isSelected}
                  disabled={isDisabled(date)}
                  onClick={() => {
                    onValueChange?.(toMonthValue(date));
                    changeOpen(false);
                  }}
                  className={cn(
                    'h-11 rounded-lg text-sm capitalize transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-45',
                    isCurrent &&
                      !isSelected &&
                      'ring-[1.5px] ring-inset ring-primary',
                    isSelected &&
                      'bg-primary text-primary-foreground hover:bg-primary'
                  )}
                >
                  {format(date, 'LLL', { locale })}
                </button>
              );
            })}
          </div>
          {clearable && selected ? (
            <div className="mt-3 border-t border-line pt-3">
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
            </div>
          ) : null}
        </PopoverContent>
      </Popover>
    );
  }
);
MonthPicker.displayName = 'MonthPicker';
