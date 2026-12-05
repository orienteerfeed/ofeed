import { Button } from '@/components/atoms';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export type AppPaginationProps = {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (page: number) => void;
};

export const AppPagination = ({
  page,
  pageSize,
  totalItems,
  onPageChange,
}: AppPaginationProps) => {
  const { t } = useTranslation();
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const canGoBack = page > 1;
  const canGoNext = page < totalPages;

  const pages = buildPagination(page, totalPages);

  return (
    <nav
      aria-label={t('Pages.Event.Report.Pagination.Label')}
      className="flex items-center justify-end gap-2 text-sm tabular-nums"
    >
      <Button
        type="button"
        variant="outline"
        size="icon"
        onClick={() => onPageChange(page - 1)}
        disabled={!canGoBack}
        aria-label={t('Pages.Event.Report.Pagination.Previous')}
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </Button>

      <div className="flex items-center gap-1">
        {pages.map((item, index) =>
          item === 'ellipsis' ? (
            <span key={`ellipsis-${index}`} className="px-1 text-ink-muted">
              …
            </span>
          ) : (
            <Button
              key={item}
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => onPageChange(item)}
              className={
                item === page
                  ? 'bg-ink text-background hover:bg-ink/90 hover:text-background'
                  : 'text-ink-muted hover:text-ink'
              }
              aria-current={item === page ? 'page' : undefined}
            >
              {item}
            </Button>
          )
        )}
      </div>

      <Button
        type="button"
        variant="outline"
        size="icon"
        onClick={() => onPageChange(page + 1)}
        disabled={!canGoNext}
        aria-label={t('Pages.Event.Report.Pagination.Next')}
      >
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </Button>
    </nav>
  );
};

const buildPagination = (current: number, total: number) => {
  if (total <= 7) {
    return Array.from({ length: total }, (_, index) => index + 1);
  }

  const pages: Array<number | 'ellipsis'> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) pages.push('ellipsis');
  for (let i = left; i <= right; i += 1) {
    pages.push(i);
  }
  if (right < total - 1) pages.push('ellipsis');
  pages.push(total);

  return pages;
};
