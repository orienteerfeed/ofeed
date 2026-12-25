import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { buttonVariants } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

const K = 'Pages.Readout.Void';
export const VOID_REASON_MAX_LENGTH = 500;

export interface ReadoutVoidTarget {
  commandId: string;
  card: string;
  /** "Lastname Firstname (Class)" of the assigned competitor, if any. */
  competitor: string | null;
}

export interface ReadoutVoidDialogProps {
  target: ReadoutVoidTarget | null;
  onCancel: () => void;
  onConfirm: (target: ReadoutVoidTarget, reason: string | null) => void;
}

/** Confirms removing a readout; the competitor result returns to before it. */
export function ReadoutVoidDialog({
  target,
  onCancel,
  onConfirm,
}: ReadoutVoidDialogProps) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  useEffect(() => {
    if (target) setReason('');
  }, [target]);

  return (
    <AlertDialog
      open={target !== null}
      onOpenChange={open => {
        if (!open) onCancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t(`${K}.Title`)}</AlertDialogTitle>
          <AlertDialogDescription>
            {target?.competitor
              ? t(`${K}.DescriptionAssigned`, {
                  card: target.card,
                  competitor: target.competitor,
                })
              : t(`${K}.DescriptionUnassigned`, { card: target?.card ?? '' })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <p className="text-sm text-muted-foreground">{t(`${K}.Kept`)}</p>
        <div className="grid gap-2">
          <Label htmlFor="readout-void-reason">{t(`${K}.Reason`)}</Label>
          <Textarea
            id="readout-void-reason"
            value={reason}
            maxLength={VOID_REASON_MAX_LENGTH}
            onChange={change => setReason(change.target.value)}
          />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>{t(`${K}.Cancel`)}</AlertDialogCancel>
          <AlertDialogAction
            className={buttonVariants({ variant: 'destructive' })}
            onClick={() => {
              if (!target) return;
              const trimmed = reason.trim().slice(0, VOID_REASON_MAX_LENGTH);
              onConfirm(target, trimmed === '' ? null : trimmed);
            }}
          >
            {t(`${K}.Confirm`)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
