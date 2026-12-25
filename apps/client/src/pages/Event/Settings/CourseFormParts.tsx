import { Loader2, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';

/** Label, control and its error or hint, tied together by `id`. */
export function FormField({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p
          id={`${id}-note`}
          role="alert"
          className="break-words text-sm text-destructive"
        >
          {error}
        </p>
      ) : hint ? (
        <div id={`${id}-note`} className="text-xs text-ink-muted">
          {hint}
        </div>
      ) : null}
    </div>
  );
}

export function EditDialogFooter({
  isNew,
  saving,
  deleteBlocked,
  onCancel,
  onDelete,
}: {
  isNew: boolean;
  saving: boolean;
  /** Why the record cannot be deleted now. */
  deleteBlocked: string | null;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      {!isNew && deleteBlocked ? (
        <p id="delete-blocked" className="text-xs text-ink-muted">
          {deleteBlocked}
        </p>
      ) : null}
      <DialogFooter className="gap-2 sm:space-x-0">
        {isNew ? null : (
          <Button
            type="button"
            variant="outline"
            className="text-destructive hover:text-destructive sm:mr-auto"
            disabled={saving || deleteBlocked !== null}
            aria-describedby={deleteBlocked ? 'delete-blocked' : undefined}
            onClick={onDelete}
          >
            <Trash2 aria-hidden className="h-4 w-4" />
            {t('Pages.Event.Settings.CourseEditor.Delete')}
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          disabled={saving}
          onClick={onCancel}
        >
          {t('Operations.Cancel', { ns: 'common' })}
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? (
            <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
          ) : null}
          {t(`Operations.${isNew ? 'Create' : 'Save'}`, { ns: 'common' })}
        </Button>
      </DialogFooter>
    </div>
  );
}
