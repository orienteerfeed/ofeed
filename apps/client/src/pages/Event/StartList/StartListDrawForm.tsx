import { startCompetitionLevelSchema } from '@repo/shared';
import { useForm, useStore } from '@tanstack/react-form';
import { Plus, Shuffle, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { GenerateStartListInput } from '@repo/shared';

import type { StartListRevision, StartListSetup } from './start-list.gql';
import {
  clock,
  corridorsOf,
  distributeClasses,
  initialDraft,
  nextCorridorId,
  parseClock,
  parseInterval,
  rulesetOf,
  startIdOf,
  toGenerateInput,
  type DrawDraft,
  type DrawDraftClass,
  type DrawDraftCorridor,
  type DrawDraftStart,
} from './start-list.utils';

export interface StartListDrawFormProps {
  eventId: string;
  setup: StartListSetup;
  /** Its configuration prefills the form. */
  previous: StartListRevision | null;
  timezone: string;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onDraw: (input: GenerateStartListInput) => void;
}

const isCount = (text: string) => /^\d{0,3}$/.test(text.trim());

/** Configuration of a draw: corridors, and how each class starts. */
export function StartListDrawForm({
  eventId,
  setup,
  previous,
  timezone,
  busy,
  error,
  onCancel,
  onDraw,
}: StartListDrawFormProps) {
  const { t, i18n } = useTranslation();
  // Once: a refetch of the setup must not discard what was typed.
  const [defaultValues] = useState<DrawDraft>(() =>
    initialDraft(setup, previous, timezone)
  );
  const form = useForm({
    defaultValues,
    onSubmit: ({ value }) => {
      const valid = toGenerateInput(value, setup, eventId, timezone);
      if (valid && !busy) onDraw(valid);
    },
  });
  const draft = useStore(form.store, state => state.values);
  const info = new Map(setup.classes.map(item => [item.classId, item]));
  const ruleset = rulesetOf(setup, draft.rulesetId);
  const methods = ruleset?.drawMethods ?? [];
  const input = toGenerateInput(draft, setup, eventId, timezone);

  const updateClasses = (change: (item: DrawDraftClass) => DrawDraftClass) =>
    form.setFieldValue('classes', classes => classes.map(change));
  const patchClass = (classId: number, change: Partial<DrawDraftClass>) =>
    updateClasses(item =>
      item.classId === classId ? { ...item, ...change } : item
    );
  const copyFirstToAll = () => {
    const [first] = draft.classes.filter(item => item.draw);
    if (!first) return;
    const { interval, drawMethod, vacantBefore, vacantAfter } = first;
    updateClasses(item =>
      item.draw
        ? { ...item, interval, drawMethod, vacantBefore, vacantAfter }
        : item
    );
  };
  const removeCorridor = (id: string) => {
    const removed = draft.corridors.find(item => item.id === id);
    const fallback = draft.corridors.find(
      item => item.id !== id && item.startId === removed?.startId
    );
    if (!removed || !fallback) return;
    form.setFieldValue('corridors', corridors =>
      corridors.filter(item => item.id !== id)
    );
    updateClasses(item =>
      item.corridorId === id ? { ...item, corridorId: fallback.id } : item
    );
  };
  const patchCorridor = (id: string, change: Partial<DrawDraftCorridor>) =>
    form.setFieldValue('corridors', corridors =>
      corridors.map(item => (item.id === id ? { ...item, ...change } : item))
    );
  const patchStart = (id: string, change: Partial<DrawDraftStart>) =>
    form.setFieldValue('starts', starts =>
      starts.map(item => (item.id === id ? { ...item, ...change } : item))
    );
  const addCorridor = (startId: string) => {
    const id = nextCorridorId(draft.corridors);
    form.setFieldValue('corridors', corridors => [
      ...corridors,
      { id, name: id, startId, maxPerStart: '' },
    ]);
  };
  const drawnCount = draft.classes.filter(item => item.draw).length;
  // Advanced settings stay closed unless the seed of the shown revision is kept.
  const [advancedOpen, setAdvancedOpen] = useState(draft.seed !== '');
  const setAllDraw = (draw: boolean) =>
    updateClasses(item => ({ ...item, draw }));
  const groups =
    draft.starts.length === 0
      ? [{ id: '', name: '', firstStart: '' }]
      : draft.starts;

  const D = 'Pages.StartList.Draw';
  return (
    <form
      aria-labelledby="start-list-draw"
      className="space-y-6 rounded-lg border border-line p-4"
      onSubmit={event => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <div>
        <h2 id="start-list-draw" className="text-lg font-bold text-ink">
          {t(`${D}.Title`)}
        </h2>
        <p className="mt-1 text-sm text-ink-muted">{t(`${D}.Hint`)}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="grid content-start gap-1.5">
          <Label htmlFor="draw-zero">{t(`${D}.ZeroTime`)}</Label>
          <Input
            id="draw-zero"
            value={draft.zeroTime}
            autoComplete="off"
            aria-invalid={!parseClock(draft.zeroTime, setup.zeroTime, timezone)}
            onChange={event =>
              form.setFieldValue('zeroTime', event.target.value)
            }
          />
        </div>
        <div className="grid content-start gap-1.5">
          <Label htmlFor="draw-ruleset">{t(`${D}.Ruleset`)}</Label>
          <NativeSelect
            id="draw-ruleset"
            value={ruleset?.id ?? ''}
            disabled={setup.rulesetId !== null}
            onChange={event => {
              const next = rulesetOf(setup, event.target.value);
              form.setFieldValue('rulesetId', event.target.value);
              if (!next) return;
              // A method the rules do not allow would only be a finding.
              updateClasses(item =>
                next.drawMethods.includes(item.drawMethod)
                  ? item
                  : { ...item, drawMethod: next.defaultDrawMethod }
              );
            }}
          >
            {setup.rulesets.map(item => (
              <option key={item.id} value={item.id}>
                {`${i18n.language.startsWith('cs') ? item.nameCs : item.nameEn} (${item.version})`}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid content-start gap-1.5">
          <Label htmlFor="draw-level">{t(`${D}.Level`)}</Label>
          <NativeSelect
            id="draw-level"
            value={setup.competitionLevel ?? draft.competitionLevel}
            disabled={setup.competitionLevel !== null}
            onChange={event =>
              form.setFieldValue(
                'competitionLevel',
                startCompetitionLevelSchema.safeParse(event.target.value)
                  .data ?? ''
              )
            }
          >
            <option value="">{t(`${D}.NoLevel`)}</option>
            {startCompetitionLevelSchema.options.map(item => (
              <option key={item} value={item}>
                {t(`${D}.Levels.${item}`)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid content-start gap-1.5">
          <Label htmlFor="draw-bib">{t(`${D}.FirstBib`)}</Label>
          <Input
            id="draw-bib"
            value={draft.firstBib}
            inputMode="numeric"
            autoComplete="off"
            placeholder={t(`${D}.KeepBibs`)}
            aria-invalid={!/^([1-9]\d{0,5})?$/.test(draft.firstBib.trim())}
            onChange={event =>
              form.setFieldValue('firstBib', event.target.value)
            }
          />
        </div>
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-ink">
          {t(`${D}.Corridors`)}
        </legend>
        <p className="text-sm text-ink-muted">{t(`${D}.CorridorsHint`)}</p>
        {draft.starts.length > 0 && (
          <p className="text-sm text-ink-muted">{t(`${D}.StartsHint`)}</p>
        )}
        {groups.map(group => (
          <div key={group.id} className="space-y-2">
            {draft.starts.length > 0 && (
              <div className="flex flex-wrap items-end gap-3">
                <h3 className="text-sm font-semibold text-ink">
                  {t(`${D}.Start`, {
                    name: group.name || t(`${D}.UnnamedStart`),
                  })}
                </h3>
                <div className="grid gap-1">
                  <Label
                    htmlFor={`draw-start-${group.id}`}
                    className="text-xs text-ink-muted"
                  >
                    {t(`${D}.StartFirst`)}
                  </Label>
                  <Input
                    id={`draw-start-${group.id}`}
                    className="w-28"
                    value={group.firstStart}
                    placeholder={t(`${D}.StartFirstPlaceholder`)}
                    autoComplete="off"
                    aria-invalid={
                      group.firstStart.trim() !== '' &&
                      !parseClock(group.firstStart, setup.zeroTime, timezone)
                    }
                    onChange={event =>
                      patchStart(group.id, { firstStart: event.target.value })
                    }
                  />
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-end gap-3">
              {corridorsOf(draft, group.id).map((corridor, index, own) => (
                <span key={corridor.id} className="flex items-end gap-1">
                  <span className="grid gap-1">
                    <Label
                      htmlFor={`draw-corridor-${corridor.id}`}
                      className="text-xs text-ink-muted"
                    >
                      {t(`${D}.CorridorName`, { number: index + 1 })}
                    </Label>
                    <Input
                      id={`draw-corridor-${corridor.id}`}
                      className="w-32"
                      value={corridor.name}
                      maxLength={64}
                      aria-invalid={corridor.name.trim() === ''}
                      onChange={event =>
                        patchCorridor(corridor.id, { name: event.target.value })
                      }
                    />
                  </span>
                  <span className="grid gap-1">
                    <Label
                      htmlFor={`draw-max-${corridor.id}`}
                      className="text-xs text-ink-muted"
                    >
                      {t(`${D}.MaxPerStart`)}
                    </Label>
                    <Input
                      id={`draw-max-${corridor.id}`}
                      className="w-28"
                      value={corridor.maxPerStart}
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder={t(`${D}.Unlimited`)}
                      aria-invalid={
                        corridor.maxPerStart.trim() !== '' &&
                        !/^[1-9]\d{0,3}$/.test(corridor.maxPerStart.trim())
                      }
                      onChange={event =>
                        patchCorridor(corridor.id, {
                          maxPerStart: event.target.value,
                        })
                      }
                    />
                  </span>
                  {own.length > 1 && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={t(`${D}.RemoveCorridor`, {
                        name: corridor.name,
                      })}
                      onClick={() => removeCorridor(corridor.id)}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  )}
                </span>
              ))}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={draft.corridors.length >= 50}
                onClick={() => addCorridor(group.id)}
              >
                <Plus aria-hidden="true" />
                {t(`${D}.AddCorridor`)}
              </Button>
            </div>
          </div>
        ))}
        {draft.corridors.length > 1 && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              form.setFieldValue('classes', distributeClasses(draft, setup))
            }
          >
            <Shuffle aria-hidden="true" />
            {t(`${D}.Distribute`)}
          </Button>
        )}
      </fieldset>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-ink">
            {t(`${D}.Classes`)}
          </h3>
          {drawnCount > 1 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-auto py-1.5 text-left whitespace-normal"
              onClick={copyFirstToAll}
            >
              {t(`${D}.CopyFirst`)}
            </Button>
          )}
        </div>
        {draft.classes.length === 0 ? (
          <p role="status" className="text-sm text-ink-muted">
            {t(`${D}.NoClasses`)}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table className="min-w-[920px]">
              <TableHeader>
                <TableRow>
                  <TableHead>
                    <Checkbox
                      aria-label={t(`${D}.DrawAll`)}
                      checked={
                        drawnCount === draft.classes.length
                          ? true
                          : drawnCount === 0
                            ? false
                            : 'indeterminate'
                      }
                      onCheckedChange={value => setAllDraw(value === true)}
                    />
                  </TableHead>
                  <TableHead>{t('Pages.StartList.Columns.Class')}</TableHead>
                  <TableHead>{t('Pages.StartList.Columns.Corridor')}</TableHead>
                  <TableHead>{t(`${D}.Interval`)}</TableHead>
                  <TableHead>
                    <span className="grid gap-1">
                      {t(`${D}.Method`)}
                      <NativeSelect
                        className="min-w-44 text-xs font-normal"
                        value=""
                        aria-label={t(`${D}.MethodAll`)}
                        onChange={event => {
                          const drawMethod = methods.find(
                            method => method === event.target.value
                          );
                          if (drawMethod)
                            updateClasses(item => ({ ...item, drawMethod }));
                        }}
                      >
                        <option value="">{t(`${D}.MethodAll`)}</option>
                        {methods.map(method => (
                          <option key={method} value={method}>
                            {t(`${D}.Methods.${method}`)}
                          </option>
                        ))}
                      </NativeSelect>
                    </span>
                  </TableHead>
                  <TableHead>{t(`${D}.FirstStart`)}</TableHead>
                  <TableHead>{t(`${D}.VacantBefore`)}</TableHead>
                  <TableHead>{t(`${D}.VacantAfter`)}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {draft.classes.map(item => {
                  const detail = info.get(item.classId);
                  const name = detail?.className ?? `#${item.classId}`;
                  const label = (field: string) => `${field}: ${name}`;
                  return (
                    <TableRow
                      key={item.classId}
                      className={item.draw ? undefined : 'text-ink-muted'}
                    >
                      <TableCell>
                        <Checkbox
                          aria-label={label(t(`${D}.DrawClass`))}
                          checked={item.draw}
                          onCheckedChange={value =>
                            patchClass(item.classId, { draw: value === true })
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <span className="font-medium text-ink">{name}</span>
                        <span className="block text-xs text-ink-muted">
                          {[
                            t('Pages.Event.Results.RunnersCount', {
                              count: detail?.competitorCount ?? 0,
                            }),
                            draft.starts.length > 0
                              ? detail?.startName || t(`${D}.UnnamedStart`)
                              : '',
                            item.draw ? '' : t(`${D}.NotDrawn`),
                            detail?.courseName,
                            detail?.windowFrom || detail?.windowTo
                              ? t(`${D}.Window`, {
                                  from: detail.windowFrom
                                    ? clock(detail.windowFrom, timezone)
                                    : '…',
                                  to: detail.windowTo
                                    ? clock(detail.windowTo, timezone)
                                    : '…',
                                })
                              : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </TableCell>
                      <TableCell>
                        <NativeSelect
                          className="min-w-24"
                          value={item.corridorId}
                          disabled={!item.draw}
                          aria-label={label(
                            t('Pages.StartList.Columns.Corridor')
                          )}
                          onChange={event =>
                            patchClass(item.classId, {
                              corridorId: event.target.value,
                            })
                          }
                        >
                          {corridorsOf(draft, startIdOf(draft, detail)).map(
                            corridor => (
                              <option key={corridor.id} value={corridor.id}>
                                {corridor.name}
                              </option>
                            )
                          )}
                        </NativeSelect>
                      </TableCell>
                      <TableCell>
                        <Input
                          className="w-20"
                          value={item.interval}
                          disabled={!item.draw}
                          aria-label={label(t(`${D}.Interval`))}
                          aria-invalid={
                            item.draw && parseInterval(item.interval) === null
                          }
                          onChange={event =>
                            patchClass(item.classId, {
                              interval: event.target.value,
                            })
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <NativeSelect
                          className="min-w-44"
                          value={item.drawMethod}
                          disabled={!item.draw}
                          aria-label={label(t(`${D}.Method`))}
                          onChange={event => {
                            const drawMethod = methods.find(
                              method => method === event.target.value
                            );
                            if (drawMethod)
                              patchClass(item.classId, { drawMethod });
                          }}
                        >
                          {methods.map(method => (
                            <option key={method} value={method}>
                              {t(`${D}.Methods.${method}`)}
                            </option>
                          ))}
                        </NativeSelect>
                      </TableCell>
                      <TableCell>
                        <Input
                          className="w-28"
                          value={item.firstStart}
                          placeholder={t(`${D}.Auto`)}
                          autoComplete="off"
                          disabled={!item.draw}
                          aria-label={label(t(`${D}.FirstStart`))}
                          aria-invalid={
                            item.draw &&
                            item.firstStart.trim() !== '' &&
                            !parseClock(
                              item.firstStart,
                              setup.zeroTime,
                              timezone
                            )
                          }
                          onChange={event =>
                            patchClass(item.classId, {
                              firstStart: event.target.value,
                            })
                          }
                        />
                      </TableCell>
                      {(['vacantBefore', 'vacantAfter'] as const).map(field => (
                        <TableCell key={field}>
                          <Input
                            className="w-16"
                            value={item[field]}
                            inputMode="numeric"
                            disabled={!item.draw}
                            aria-label={label(
                              t(
                                `${D}.${field === 'vacantBefore' ? 'VacantBefore' : 'VacantAfter'}`
                              )
                            )}
                            aria-invalid={item.draw && !isCount(item[field])}
                            onChange={event =>
                              patchClass(item.classId, {
                                [field]: event.target.value,
                              })
                            }
                          />
                        </TableCell>
                      ))}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <details
        className="group max-w-xl rounded-lg border border-line px-4 py-3"
        open={advancedOpen}
        onToggle={event => setAdvancedOpen(event.currentTarget.open)}
      >
        <summary className="cursor-pointer rounded-sm text-sm font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {t(`${D}.Advanced`)}
        </summary>
        <div className="mt-3 grid max-w-sm gap-1.5">
          <Label htmlFor="draw-seed">{t(`${D}.Seed`)}</Label>
          <Input
            id="draw-seed"
            value={draft.seed}
            maxLength={64}
            autoComplete="off"
            placeholder={t(`${D}.SeedRandom`)}
            aria-describedby="draw-seed-hint"
            onChange={event => form.setFieldValue('seed', event.target.value)}
          />
          <p id="draw-seed-hint" className="text-xs text-ink-muted">
            {t(`${D}.SeedHint`)}
          </p>
        </div>
      </details>

      {drawnCount === 0 && draft.classes.length > 0 && (
        <p role="status" className="text-sm text-ink-muted">
          {t(`${D}.NoneDrawn`)}
        </p>
      )}
      {!input && drawnCount > 0 && (
        <p role="status" className="text-sm text-destructive">
          {t(`${D}.Invalid`)}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !input}>
          {t(`${D}.Submit`)}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={onCancel}
        >
          {t('Pages.StartList.Cancel')}
        </Button>
      </div>
    </form>
  );
}
