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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';

import type { StartListRevision, StartListStart } from './start-list.gql';
import {
  clock,
  nameOf,
  parseClock,
  swapChanges,
  type StartChange,
} from './start-list.utils';

export interface EditTarget {
  competitorId: number;
  classId: number;
  firstname: string | null;
  lastname: string | null;
  organisation: string | null;
  start: StartListStart | null;
}

type Mode = 'vacant' | 'swap' | 'time' | 'remove';

export interface StartListEditDialogProps {
  target: EditTarget;
  revision: StartListRevision;
  timezone: string;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onSave: (changes: StartChange[]) => void;
}

/** Moves, swaps or removes one start. Mount it per target. */
export function StartListEditDialog({
  target,
  revision,
  timezone,
  busy,
  error,
  onCancel,
  onSave,
}: StartListEditDialogProps) {
  const { t } = useTranslation();
  const unknown = t('Pages.StartList.Table.Unknown');
  const { start } = target;
  const vacancies = revision.vacancies.filter(
    item => item.classId === target.classId
  );
  const others = start
    ? revision.starts.filter(
        item =>
          item.classId === target.classId &&
          item.competitorId !== target.competitorId
      )
    : [];
  const modes: Mode[] = [
    ...(vacancies.length > 0 ? (['vacant'] as const) : []),
    ...(others.length > 0 ? (['swap'] as const) : []),
    'time',
    ...(start ? (['remove'] as const) : []),
  ];
  const [mode, setMode] = useState<Mode>(modes[0]!);
  const [vacancy, setVacancy] = useState(vacancies[0]?.startTime ?? '');
  const [other, setOther] = useState(others[0]?.competitorId ?? 0);
  const [time, setTime] = useState(
    start ? clock(start.startTime, timezone) : ''
  );

  const parsed = parseClock(time, revision.zeroTime, timezone);
  const changes = (): StartChange[] | null => {
    const { competitorId } = target;
    switch (mode) {
      case 'vacant':
        return vacancy ? [{ competitorId, startTime: vacancy }] : null;
      case 'swap': {
        const partner = others.find(item => item.competitorId === other);
        return start && partner ? swapChanges(start, partner) : null;
      }
      case 'time':
        return parsed ? [{ competitorId, startTime: parsed }] : null;
      case 'remove':
        return [{ competitorId, startTime: null }];
    }
  };
  const pending = changes();

  return (
    <Dialog open onOpenChange={open => !open && !busy && onCancel()}>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={event => {
            event.preventDefault();
            if (pending && !busy) onSave(pending);
          }}
        >
          <DialogHeader>
            <DialogTitle>{nameOf(target, unknown)}</DialogTitle>
            <DialogDescription>
              {start
                ? t('Pages.StartList.Edit.Current', {
                    time: clock(start.startTime, timezone),
                  })
                : t('Pages.StartList.Edit.NoStart')}
            </DialogDescription>
          </DialogHeader>
          <fieldset className="space-y-2">
            <legend className="sr-only">
              {t('Pages.StartList.Edit.Choose')}
            </legend>
            {modes.map(item => (
              <label key={item} className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="start-edit-mode"
                  value={item}
                  checked={mode === item}
                  onChange={() => setMode(item)}
                />
                {t(`Pages.StartList.Edit.Modes.${item}`)}
              </label>
            ))}
          </fieldset>
          {mode === 'vacant' && (
            <div className="grid gap-1.5">
              <Label htmlFor="start-edit-vacancy">
                {t('Pages.StartList.Edit.Vacancy')}
              </Label>
              <NativeSelect
                id="start-edit-vacancy"
                value={vacancy}
                onChange={event => setVacancy(event.target.value)}
              >
                {vacancies.map(item => (
                  <option key={item.startTime} value={item.startTime}>
                    {clock(item.startTime, timezone)}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          {mode === 'swap' && (
            <div className="grid gap-1.5">
              <Label htmlFor="start-edit-other">
                {t('Pages.StartList.Edit.Other')}
              </Label>
              <NativeSelect
                id="start-edit-other"
                value={other}
                onChange={event => setOther(Number(event.target.value))}
              >
                {others.map(item => (
                  <option key={item.competitorId} value={item.competitorId}>
                    {`${clock(item.startTime, timezone)} ${nameOf(item, unknown)}`}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          {mode === 'time' && (
            <div className="grid gap-1.5">
              <Label htmlFor="start-edit-time">
                {t('Pages.StartList.Edit.Time')}
              </Label>
              <Input
                id="start-edit-time"
                value={time}
                placeholder="10:32:00"
                inputMode="numeric"
                autoComplete="off"
                aria-invalid={time !== '' && !parsed}
                onChange={event => setTime(event.target.value)}
              />
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={onCancel}
            >
              {t('Pages.StartList.Cancel')}
            </Button>
            <Button type="submit" disabled={busy || !pending}>
              {t('Pages.StartList.Edit.Save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
