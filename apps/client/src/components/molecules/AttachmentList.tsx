import { Button } from '@/components/ui/button';
import {
  formatFileSize,
  type AttachmentItem,
} from '@/lib/feedback/attachments';
import { FEEDBACK_LIMITS } from '@repo/shared';
import { FileText, ImageIcon, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export interface AttachmentListProps {
  items: readonly AttachmentItem[];
  onRemove: (id: string) => void;
}

/** Selected files with a per-file error when one is not acceptable. */
export function AttachmentList({ items, onRemove }: AttachmentListProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  if (items.length === 0) return null;

  return (
    <ul className="space-y-2" aria-label={t('Pages.Report.Attachments.Label')}>
      {items.map(item => {
        const isImage = item.file.type.startsWith('image/');
        const Icon = isImage ? ImageIcon : FileText;
        return (
          <li
            key={item.id}
            data-testid="attachment-item"
            data-invalid={item.error ? 'true' : undefined}
            className="flex items-center gap-3 rounded-lg border border-line bg-raised p-2 data-[invalid=true]:border-destructive"
          >
            <span className="flex size-11 shrink-0 items-center justify-center rounded-md bg-surface text-ink-muted">
              <Icon aria-hidden className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-ink">
                {item.file.name}
              </p>
              {item.error ? (
                <p role="alert" className="text-xs text-destructive">
                  {t(`Pages.Report.Attachments.Error.${item.error}`, {
                    size: FEEDBACK_LIMITS.maxFileBytes / (1024 * 1024),
                    count: FEEDBACK_LIMITS.maxFiles,
                  })}
                </p>
              ) : (
                <p className="text-xs tabular-nums text-ink-muted">
                  {formatFileSize(item.file.size, locale)}
                </p>
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => onRemove(item.id)}
              aria-label={t('Pages.Report.Attachments.Remove', {
                name: item.file.name,
              })}
            >
              <X aria-hidden />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
