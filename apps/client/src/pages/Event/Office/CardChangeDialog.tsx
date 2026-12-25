import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

import { findDuplicates, type DeskPerson } from '@/lib/office/duplicates';

import { DuplicateList } from './DuplicateList';
import type { OfficeCompetitor } from './useOfficeData';

const CARD_PATTERN = /^[1-9][0-9]{0,9}$/;
const MAX_CARD = 4_294_967_295;

export function parseCardNumber(input: string): number | null {
  const text = input.trim();
  if (!CARD_PATTERN.test(text)) return null;
  const value = Number(text);
  return value <= MAX_CARD ? value : null;
}

interface CardChangeDialogProps {
  competitor: OfficeCompetitor | null;
  /** Everybody who may hold the card. */
  people: readonly DeskPerson[];
  onCancel: () => void;
  onConfirm: (cardNumber: number) => Promise<void>;
  describeError: (cause: unknown) => string;
}

export function CardChangeDialog({
  competitor,
  people,
  onCancel,
  onConfirm,
  describeError,
}: CardChangeDialogProps) {
  const { t } = useTranslation();
  const [card, setCard] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    setCard('');
    setFailure(null);
  }, [competitor]);

  const cardNumber = parseCardNumber(card);
  const unchanged = cardNumber !== null && cardNumber === competitor?.card;
  // Only a hint: the list can be older than card changes waiting to synchronize.
  const holders = findDuplicates(
    { identity: null, card: cardNumber },
    people.filter(person => person.competitorId !== competitor?.id),
    new Date().getFullYear()
  );

  const confirm = async () => {
    if (cardNumber === null || unchanged) return;
    setBusy(true);
    setFailure(null);
    try {
      await onConfirm(cardNumber);
    } catch (cause) {
      setFailure(describeError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={competitor !== null}
      onOpenChange={next => !next && onCancel()}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Pages.Office.Card.Title')}</DialogTitle>
          <DialogDescription>
            {competitor &&
              t('Pages.Office.Card.Description', {
                name: `${competitor.lastname} ${competitor.firstname}`,
                card: competitor.card ?? '—',
              })}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label htmlFor="office-card-number">
            {t('Pages.Office.Card.NewCard')}
          </Label>
          <Input
            id="office-card-number"
            inputMode="numeric"
            value={card}
            onChange={event => setCard(event.target.value)}
            aria-invalid={card !== '' && cardNumber === null}
          />
          {card !== '' && cardNumber === null && (
            <p className="text-sm text-destructive">
              {t('Pages.Office.Card.Invalid')}
            </p>
          )}
          {unchanged && (
            <p className="text-sm text-muted-foreground">
              {t('Pages.Office.Card.Unchanged')}
            </p>
          )}
          <DuplicateList duplicates={holders} />
          {failure && (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={busy}>
            {t('Pages.Office.Cancel')}
          </Button>
          <Button
            onClick={confirm}
            disabled={busy || cardNumber === null || unchanged}
          >
            {t('Pages.Office.Card.Confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
