import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import {
  hasDisplayableCourseClimb,
  hasDisplayableCourseInfo,
  hasDisplayableCourseLength,
} from '@/lib/course-info';
import { cn } from '@/lib/utils';
import { Search, SlidersHorizontal } from 'lucide-react';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/atoms';

interface Class {
  id: number;
  name: string;
  length?: number;
  climb?: number;
}

interface ClassSelectProps {
  classes: Class[];
  selectedClass: number | null;
  onClassChange: (classId: number) => void;
  currentClass: Class;
}

// Sheet sizing limits (in px). The sheet height is user-adjustable within these
// bounds; the upper bound is additionally clamped to the viewport at drag time.
const MIN_SHEET_HEIGHT = 200;
const DEFAULT_HEIGHT_RATIO = 0.8;
const MAX_HEIGHT_RATIO = 0.9;
// How far past the minimum the user must drag down to dismiss (close) the sheet.
const DISMISS_THRESHOLD = 56;

const getDefaultHeight = () =>
  typeof window !== 'undefined'
    ? Math.round(window.innerHeight * DEFAULT_HEIGHT_RATIO)
    : 600;

const getMaxHeight = () =>
  typeof window !== 'undefined'
    ? Math.round(window.innerHeight * MAX_HEIGHT_RATIO)
    : 800;

export const ClassSelect: React.FC<ClassSelectProps> = ({
  classes,
  selectedClass,
  onClassChange,
  currentClass,
}) => {
  const { t } = useTranslation();
  const [isSheetOpen, setIsSheetOpen] = useState(false);

  // Sheet-behavior state. Height is fully adjustable (not fixed); dragging
  // disables the height transition for responsive feedback.
  const [sheetHeight, setSheetHeight] = useState(getDefaultHeight);
  const [isDragging, setIsDragging] = useState(false);

  const dragState = useRef<{ startY: number; startHeight: number } | null>(
    null
  );
  const selectedButtonRef = useRef<HTMLButtonElement | null>(null);

  // Reset to a sensible default each time the sheet opens.
  useEffect(() => {
    if (isSheetOpen) {
      setSheetHeight(getDefaultHeight());
    }
  }, [isSheetOpen]);

  // Scroll the selected class into view each time the sheet opens, so it's
  // visible without the user having to scroll and search for it.
  useEffect(() => {
    if (!isSheetOpen) return;
    const frame = requestAnimationFrame(() => {
      selectedButtonRef.current?.scrollIntoView({
        block: 'center',
        inline: 'center',
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [isSheetOpen]);

  const handleDragStart = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragState.current = {
        startY: e.clientY,
        startHeight: sheetHeight,
      };
      setIsDragging(true);
    },
    [sheetHeight]
  );

  const handleDragMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (!dragState.current) return;
    // Dragging up (smaller clientY) increases height; down decreases it.
    const delta = dragState.current.startY - e.clientY;
    const next = dragState.current.startHeight + delta;

    // Pulled well below the minimum (e.g. a quick swipe down) → close the sheet.
    if (next < MIN_SHEET_HEIGHT - DISMISS_THRESHOLD) {
      dragState.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setIsDragging(false);
      setIsSheetOpen(false);
      return;
    }

    const clamped = Math.min(getMaxHeight(), Math.max(MIN_SHEET_HEIGHT, next));
    setSheetHeight(clamped);
  }, []);

  const handleDragEnd = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragState.current = null;
    setIsDragging(false);
  }, []);

  // Create a sorted copy of classes for display
  const sortedClasses = useMemo(() => {
    return [...classes].sort((a, b) => a.name.localeCompare(b.name));
  }, [classes]);

  return (
    <>
      <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
        <SheetTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            className="size-9 shrink-0 bg-transparent"
            aria-label={t('Pages.Event.ClassSelect.AllCategories')}
            title={t('Pages.Event.ClassSelect.AllCategories')}
            data-current-class={currentClass.name}
          >
            <SlidersHorizontal aria-hidden="true" className="size-4" />
          </Button>
        </SheetTrigger>
        <SheetContent
          side="bottom"
          className="w-full rounded-t-2xl flex flex-col overflow-hidden p-0"
          style={{
            height: sheetHeight,
            maxHeight: '90vh',
            transition: isDragging ? 'none' : 'height 200ms ease',
          }}
        >
          <SheetHeader className="text-left shrink-0 px-6 pt-2">
            {/* Drag handle: drag up/down to resize the sheet height. */}
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label={t('Pages.Event.ClassSelect.ResizePanel')}
              onPointerDown={handleDragStart}
              onPointerMove={handleDragMove}
              onPointerUp={handleDragEnd}
              onPointerCancel={handleDragEnd}
              className={cn(
                'group flex w-full touch-none cursor-row-resize select-none flex-col items-center pb-1 pt-1',
                isDragging && 'cursor-grabbing'
              )}
            >
              <span className="h-1.5 w-12 rounded-full bg-line-strong/60 transition-colors group-hover:bg-line-strong" />
            </div>

            <SheetTitle>{t('Pages.Event.ClassSelect.Title')}</SheetTitle>
            <SheetDescription className="sr-only">
              {t('Pages.Event.ClassSelect.Description')}
            </SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto px-6 pb-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {sortedClasses.map(classItem => (
                <ClassButton
                  key={classItem.id}
                  ref={
                    selectedClass === classItem.id
                      ? selectedButtonRef
                      : undefined
                  }
                  classItem={classItem}
                  isSelected={selectedClass === classItem.id}
                  onSelect={() => {
                    onClassChange(classItem.id);
                    setIsSheetOpen(false);
                  }}
                />
              ))}
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
};

interface ClassButtonProps {
  classItem: Class;
  isSelected: boolean;
  onSelect: () => void;
}

const ClassButton = React.forwardRef<HTMLButtonElement, ClassButtonProps>(
  ({ classItem, isSelected, onSelect }, ref) => {
    const hasCourseInfo = hasDisplayableCourseInfo(classItem);
    const showLength = hasDisplayableCourseLength(classItem.length);
    const showClimb = hasDisplayableCourseClimb(classItem);
    const lengthLabel = showLength
      ? `${((classItem.length ?? 0) / 1000).toFixed(1)}km`
      : null;
    const climbLabel = showClimb ? `${classItem.climb ?? 0}m` : null;

    return (
      <Button
        ref={ref}
        variant={isSelected ? 'default' : 'outline'}
        className="h-16 text-base font-semibold"
        onClick={onSelect}
      >
        <div className="flex flex-col items-center gap-1">
          <span>{classItem.name}</span>
          {hasCourseInfo && (
            <div className="flex gap-2 text-xs font-normal opacity-80">
              {lengthLabel && <span>{lengthLabel}</span>}
              {showClimb && showLength && (
                <span className="text-muted-foreground">•</span>
              )}
              {climbLabel && <span>{climbLabel}</span>}
            </div>
          )}
        </div>
      </Button>
    );
  }
);
ClassButton.displayName = 'ClassButton';

interface ClassListProps {
  classes: Class[];
  selectedClass: number | null;
  onClassChange: (classId: number) => void;
  /** Competitor count of the selected class, when the results view knows it. */
  selectedCount?: number | null;
  className?: string;
  /** Heading and accessible name; defaults to "Categories" (clubs reuse it). */
  title?: string;
}

const DRAG_THRESHOLD_PX = 5;

/** Horizontal, scrollable category chips (mobile results and splits). */
export const ClassChips: React.FC<ClassListProps> = ({
  classes,
  selectedClass,
  onClassChange,
  className,
}) => {
  const { t } = useTranslation();
  const scroller = useRef<HTMLDivElement | null>(null);

  // Bring the selected chip into the strip without scrolling the page.
  useEffect(() => {
    const container = scroller.current;
    const chip = container?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!container || !chip) return;
    const chipLeft = chip.offsetLeft - container.offsetLeft;
    const chipRight = chipLeft + chip.offsetWidth;
    if (chipLeft < container.scrollLeft) {
      container.scrollLeft = chipLeft;
    } else if (chipRight > container.scrollLeft + container.clientWidth) {
      container.scrollLeft = chipRight - container.clientWidth;
    }
  }, [selectedClass]);

  // Mouse users: the vertical wheel scrolls the strip sideways (non-passive
  // listener so the page does not scroll while the strip can).
  useEffect(() => {
    const container = scroller.current;
    if (!container) return;
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      const max = container.scrollWidth - container.clientWidth;
      if (max <= 0) return;
      const next = container.scrollLeft + event.deltaY;
      if (next <= 0 && container.scrollLeft <= 0) return;
      if (next >= max && container.scrollLeft >= max) return;
      event.preventDefault();
      container.scrollLeft = Math.min(max, Math.max(0, next));
    };
    container.addEventListener('wheel', onWheel, { passive: false });
    return () => container.removeEventListener('wheel', onWheel);
  }, []);

  // Mouse users can also drag the strip; a drag never selects a class.
  const drag = useRef<{
    startX: number;
    scrollLeft: number;
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    drag.current = {
      startX: event.clientX,
      scrollLeft: event.currentTarget.scrollLeft,
      moved: false,
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state) return;
    const distance = event.clientX - state.startX;
    if (!state.moved && Math.abs(distance) < DRAG_THRESHOLD_PX) return;
    if (!state.moved) {
      state.moved = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    event.currentTarget.scrollLeft = state.scrollLeft - distance;
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    drag.current = null;
    if (!state?.moved) return;
    suppressClick.current = true;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleClickCapture = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!suppressClick.current) return;
    suppressClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      ref={scroller}
      role="group"
      aria-label={t('Pages.Event.ClassSelect.Categories')}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onClickCapture={handleClickCapture}
      className={cn(
        'flex min-w-0 gap-1.5 overflow-x-auto pb-1 select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className
      )}
    >
      {classes.map(classItem => {
        const isSelected = classItem.id === selectedClass;
        return (
          <button
            key={classItem.id}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onClassChange(classItem.id)}
            className={cn(
              'h-9 shrink-0 rounded-md border px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              isSelected
                ? 'border-ink bg-surface text-ink'
                : 'border-transparent text-ink-muted hover:bg-surface hover:text-ink'
            )}
          >
            {classItem.name}
          </button>
        );
      })}
    </div>
  );
};

const normalizeClassName = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase();

/** Desktop category (or club) list with a filter, as in the results design. */
const SIDEBAR_DESKTOP_QUERY = '(min-width: 64rem)';
const SIDEBAR_BOTTOM_GAP_PX = 24;
const SIDEBAR_MIN_HEIGHT_PX = 240;

export const ClassSidebar: React.FC<ClassListProps> = ({
  classes,
  selectedClass,
  onClassChange,
  selectedCount,
  className,
  title,
}) => {
  const { t } = useTranslation();
  const heading = title ?? t('Pages.Event.ClassSelect.Categories');
  const [filter, setFilter] = useState('');
  const listRef = useRef<HTMLUListElement>(null);
  const navRef = useRef<HTMLElement>(null);

  // On desktop the sidebar is sticky; cap its height to the space between its
  // current top edge and the bottom of the window so it never extends the
  // page (its list scrolls instead).
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const desktop = window.matchMedia(SIDEBAR_DESKTOP_QUERY);
    let frame = 0;
    const update = () => {
      frame = 0;
      if (!desktop.matches) {
        nav.style.maxHeight = '';
        return;
      }
      const stickyTop = Number.parseFloat(getComputedStyle(nav).top) || 0;
      const top = Math.max(nav.getBoundingClientRect().top, stickyTop);
      const available = window.innerHeight - top - SIDEBAR_BOTTOM_GAP_PX;
      nav.style.maxHeight = `${Math.max(SIDEBAR_MIN_HEIGHT_PX, available)}px`;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    desktop.addEventListener('change', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      desktop.removeEventListener('change', schedule);
      nav.style.maxHeight = '';
    };
  }, []);
  const query = normalizeClassName(filter.trim());
  const visible = query
    ? classes.filter(classItem =>
        normalizeClassName(classItem.name).includes(query)
      )
    : classes;

  // Keep the selected class visible inside the scrollable list without
  // scrolling the page (scrollIntoView would also move the window).
  useEffect(() => {
    const list = listRef.current;
    const selected = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!list || !selected) return;
    const top = selected.offsetTop - list.offsetTop;
    const bottom = top + selected.offsetHeight;
    if (top < list.scrollTop) {
      list.scrollTop = top;
    } else if (bottom > list.scrollTop + list.clientHeight) {
      list.scrollTop = bottom - list.clientHeight;
    }
  }, [selectedClass]);

  return (
    <nav
      ref={navRef}
      aria-label={heading}
      className={cn('flex min-h-0 flex-col gap-2', className)}
    >
      <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
        {heading}
      </h2>
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
        />
        <input
          type="search"
          value={filter}
          onChange={event => setFilter(event.target.value)}
          placeholder={t('Pages.Event.ClassSelect.Filter')}
          aria-label={t('Pages.Event.ClassSelect.Filter')}
          className="h-9 w-full rounded-md border border-transparent bg-surface pl-8 pr-2 text-sm text-ink placeholder:text-ink-muted focus-visible:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
        />
      </div>
      {/* Scrolls on its own when the sidebar is capped to the viewport. */}
      <ul
        ref={listRef}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain pr-1 [scrollbar-color:var(--line-strong)_transparent] [scrollbar-width:thin] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-line-strong [&::-webkit-scrollbar-track]:bg-transparent"
      >
        {visible.map(classItem => {
          const isSelected = classItem.id === selectedClass;
          return (
            <li key={classItem.id}>
              <button
                type="button"
                aria-current={isSelected ? 'true' : undefined}
                onClick={() => onClassChange(classItem.id)}
                className={cn(
                  'flex h-10 w-full shrink-0 items-center justify-between gap-2 rounded-md px-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  isSelected
                    ? 'bg-surface font-semibold text-ink'
                    : 'font-medium text-ink hover:bg-surface'
                )}
              >
                <span className="truncate">{classItem.name}</span>
                {isSelected && typeof selectedCount === 'number' && (
                  <span className="text-xs font-normal tabular-nums text-ink-muted">
                    {selectedCount}
                  </span>
                )}
              </button>
            </li>
          );
        })}
        {visible.length === 0 && (
          <li className="px-3 py-2 text-sm text-ink-muted">
            {t('Pages.Event.ClassSelect.NoMatches')}
          </li>
        )}
      </ul>
    </nav>
  );
};
