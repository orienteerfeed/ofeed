import { FeedbackForm } from '@/components/organisms/FeedbackForm';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from '@/components/ui/sheet';
import { useIsMobile } from '@/hooks/use-mobile';
import { useReportDialogStore } from '@/stores/report-dialog-store';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Single host for the report form: a dialog on desktop, a bottom sheet on
 * mobile. Open it with `ReportTrigger` or `useReportDialogStore().open`.
 */
export function ReportDialogHost() {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const { isOpen, route, type, close, setHostMounted } = useReportDialogStore();

  useEffect(() => {
    setHostMounted(true);
    return () => setHostMounted(false);
  }, [setHostMounted]);

  const title = t('Pages.Report.Dialog.Title');
  const description = t('Pages.Report.Dialog.Description');
  const onOpenChange = (open: boolean) => {
    if (!open) close();
  };

  if (isMobile) {
    return (
      <Sheet open={isOpen} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          className="max-h-[92vh] overflow-y-auto rounded-t-xl px-4 pb-6 pt-4"
        >
          <SheetTitle className="text-xl font-bold text-ink">
            {title}
          </SheetTitle>
          <SheetDescription className="sr-only">{description}</SheetDescription>
          <FeedbackForm
            variant="sheet"
            route={route}
            initialType={type}
            onClose={close}
          />
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-[560px] overflow-y-auto rounded-xl">
        <div>
          <DialogTitle className="text-xl font-bold text-ink">
            {title}
          </DialogTitle>
          <DialogDescription className="mt-1 text-sm text-ink-muted">
            {description}
          </DialogDescription>
        </div>
        <FeedbackForm
          variant="dialog"
          route={route}
          initialType={type}
          onClose={close}
        />
      </DialogContent>
    </Dialog>
  );
}
