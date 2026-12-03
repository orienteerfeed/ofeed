import { Star } from 'lucide-react';
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useEventFavorites } from './EventFavoritesProvider';
import { EventFavoritesView } from './EventFavoritesView';

export function EventFavoritesAction({
  inMenu = false,
  onOpen,
  buttonRef,
}: {
  inMenu?: boolean;
  onOpen: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  const { t } = useTranslation();
  const favorites = useEventFavorites();
  if (!favorites?.ids.size) return null;

  const label = (
    <>
      <Star aria-hidden="true" className="size-4" />
      {t('Favorites.Title')}
    </>
  );

  return inMenu ? (
    <DropdownMenuItem aria-haspopup="dialog" onSelect={onOpen}>
      {label}
    </DropdownMenuItem>
  ) : (
    <Button
      ref={buttonRef}
      variant="outline"
      size="sm"
      aria-haspopup="dialog"
      onClick={onOpen}
    >
      {label}
    </Button>
  );
}

export function EventFavoritesDialog({
  open,
  onOpenChange,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const { t } = useTranslation();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[85dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-lg"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogTitle className="pr-6">{t('Favorites.Title')}</DialogTitle>
        <EventFavoritesView />
      </DialogContent>
    </Dialog>
  );
}
