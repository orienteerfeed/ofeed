import { gql } from '@apollo/client';
import { useQuery } from '@apollo/client/react';
import { useState } from 'react';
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
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const COMPETITORS_BY_CLASS = gql`
  query ReadoutCompetitorsByClass($id: Int!) {
    competitorsByClass(id: $id) {
      id
      firstname
      lastname
      card
    }
  }
`;

interface CompetitorOption {
  id: number;
  firstname: string;
  lastname: string;
  card: number | null;
}

export interface ReadoutAssignDialogProps {
  open: boolean;
  cardLabel: string;
  classes: ReadonlyArray<{ id: number; name: string }>;
  onCancel: () => void;
  onConfirm: (competitorId: number) => Promise<void>;
}

export function ReadoutAssignDialog({
  open,
  cardLabel,
  classes,
  onCancel,
  onConfirm,
}: ReadoutAssignDialogProps) {
  const { t } = useTranslation();
  const [classId, setClassId] = useState('');
  const [competitorId, setCompetitorId] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const competitors = useQuery<
    { competitorsByClass: CompetitorOption[] | null },
    { id: number }
  >(COMPETITORS_BY_CLASS, {
    variables: { id: Number(classId) },
    skip: classId === '',
  });
  const options = competitors.data?.competitorsByClass ?? [];

  const confirm = async () => {
    setBusy(true);
    setFailure(null);
    try {
      await onConfirm(Number(competitorId));
      setClassId('');
      setCompetitorId('');
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={next => !next && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Pages.Readout.Assign.Title')}</DialogTitle>
          <DialogDescription>
            {t('Pages.Readout.Assign.Description', { card: cardLabel })}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="readout-assign-class">
              {t('Pages.Readout.Assign.Class')}
            </Label>
            <Select
              value={classId}
              onValueChange={value => {
                setClassId(value);
                setCompetitorId('');
              }}
            >
              <SelectTrigger id="readout-assign-class">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {classes.map(item => (
                  <SelectItem key={item.id} value={String(item.id)}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="readout-assign-competitor">
              {t('Pages.Readout.Assign.Competitor')}
            </Label>
            <Select
              value={competitorId}
              onValueChange={setCompetitorId}
              disabled={classId === '' || competitors.loading}
            >
              <SelectTrigger id="readout-assign-competitor">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {options.map(item => (
                  <SelectItem key={item.id} value={String(item.id)}>
                    {`${item.lastname} ${item.firstname}`}
                    {item.card ? ` (${item.card})` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {(failure || competitors.error) && (
            <p role="alert" className="text-sm text-destructive">
              {failure ?? competitors.error?.message}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={busy}>
            {t('Pages.Readout.Assign.Cancel')}
          </Button>
          <Button onClick={confirm} disabled={busy || competitorId === ''}>
            {t('Pages.Readout.Assign.Confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
