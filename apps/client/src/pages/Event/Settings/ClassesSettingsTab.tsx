import { useMutation, useQuery } from '@apollo/client/react';
import { TFunction } from 'i18next';
import {
  Clock,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import {
  Button,
  Checkbox,
  Experimental,
  Input,
  Select,
} from '@/components/atoms';
import { cn } from '@/lib/utils';
import { ConfirmDialog } from '@/components/molecules';
import { AppDataTable } from '@/components/organisms';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { Event } from '@/types/event';
import { toast } from '@/utils';

import {
  NONE,
  toFeeOrNull,
  toIntOrNull,
  validateMaxCompetitors,
  type ClassRow,
} from './class-form';
import { ClassDialog } from './ClassDialog';
import {
  CLASS_DELETE,
  CLASS_UPDATE,
  EVENT_CLASSES,
  LOAD_CLASS_DEFINITIONS_FROM_EXTERNAL_SYSTEM,
} from './classes.gql';
import { ClassStartTimesDialog } from './ClassStartTimesDialog';
import { ExternallyManagedNotice } from './data-source/ExternallyManagedNotice';

type EventClassesData = { eventClasses: ClassRow[] | null };
type ClassPatch = Partial<Omit<ClassRow, 'id' | 'name'>>;

interface ClassesSettingsTabProps {
  t: TFunction;
  eventId: string;
  isRelay: boolean;
  timezone: string;
  externalSource?: 'ORIS' | 'EVENTOR' | null;
  externalEventId?: string | null;
  /** Only OFeed lets the organizer create and rename classes. */
  dataSource?: Event['dataSource'];
}

function validateBirthYear(year: number | null): 'tooShort' | null {
  if (year === null) return null;
  return year < 1000 ? 'tooShort' : null;
}

export const ClassesSettingsTab = ({
  t,
  eventId,
  isRelay,
  timezone,
  externalSource,
  externalEventId,
  dataSource = null,
}: ClassesSettingsTabProps) => {
  const { data, loading, error, refetch } = useQuery<EventClassesData>(
    EVENT_CLASSES,
    {
      variables: { eventId },
    }
  );
  const [classUpdate] = useMutation(CLASS_UPDATE);
  const [classDelete] = useMutation(CLASS_DELETE);
  const [loadClassDefinitions, { loading: loadingClassDefinitions }] =
    useMutation(LOAD_CLASS_DEFINITIONS_FROM_EXTERNAL_SYSTEM);

  const [rows, setRows] = useState<ClassRow[]>([]);
  const committedRowsRef = useRef<ClassRow[]>([]);
  const [startTimesClass, setStartTimesClass] = useState<ClassRow | null>(null);
  const [confirmLoadOpen, setConfirmLoadOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ClassRow | null>(null);
  const [deletingClass, setDeletingClass] = useState(false);
  const deletingRef = useRef(false);
  const canManage = dataSource === 'OFEED';
  const [editing, setEditing] = useState<{ row: ClassRow | null } | null>(null);

  const handleDelete = async () => {
    if (!deleteTarget || deletingRef.current) return;
    deletingRef.current = true;
    setDeletingClass(true);
    const classId = deleteTarget.id;
    setDeleteTarget(null);
    try {
      await classDelete({
        variables: { eventId, classId },
        update: cache => {
          cache.updateQuery<EventClassesData>(
            { query: EVENT_CLASSES, variables: { eventId } },
            current =>
              current
                ? {
                    ...current,
                    eventClasses:
                      current.eventClasses?.filter(row => row.id !== classId) ??
                      null,
                  }
                : current
          );
        },
      });
      setRows(current => current.filter(row => row.id !== classId));
      committedRowsRef.current = committedRowsRef.current.filter(
        row => row.id !== classId
      );
      setStartTimesClass(current => (current?.id === classId ? null : current));
      toast({
        title: t('Operations.Success', { ns: 'common' }),
        description: t('Pages.Event.Settings.Classes.Delete.Success'),
      });
      // A refresh failure must not report an already committed deletion as failed.
      await refetch().catch(() => undefined);
    } catch {
      toast({
        title: t('Operations.Error', { ns: 'common' }),
        description: t('Pages.Event.Settings.Classes.Delete.Error'),
        variant: 'error',
      });
    } finally {
      deletingRef.current = false;
      setDeletingClass(false);
    }
  };

  useEffect(() => {
    if (data?.eventClasses) {
      setRows(data.eventClasses);
      committedRowsRef.current = data.eventClasses;
    }
  }, [data?.eventClasses]);

  const columnCount = isRelay ? 15 : 13;
  const startNames = [
    ...new Set(
      (data?.eventClasses ?? []).flatMap(row => row.startName?.trim() || [])
    ),
  ].sort((a, b) => a.localeCompare(b));
  const canLoadClassDefinitions =
    Boolean(externalSource && externalEventId) && rows.length > 0;
  const externalSourceLabel = externalSource
    ? t(
        `Pages.Event.Form.Import.Providers.${externalSource}`,
        externalSource === 'EVENTOR' ? 'Eventor' : 'ORIS'
      )
    : '';

  // Age is stored in the DB, but entered/displayed as a birth year for clarity.
  // Conversion is pinned to the current calendar year:
  //   age = refYear - birthYear  /  birthYear = refYear - age
  // Because of this inversion the "from" (earliest, oldest) birth year maps to
  // maxAge, and the "to" (latest, youngest) birth year maps to minAge — which
  // keeps the stored `minAge <= maxAge` invariant whenever `from <= to`.
  const refYear = new Date().getFullYear();
  const ageToBirthYear = (age: number | null): number | null =>
    age == null ? null : refYear - age;
  const birthYearToAge = (value: string): number | null => {
    const year = toIntOrNull(value);
    return year == null ? null : refYear - year;
  };

  const applyPatch = (source: ClassRow[], classId: number, patch: ClassPatch) =>
    source.map(row => (row.id === classId ? { ...row, ...patch } : row));

  const committedPatch = (
    classId: number,
    keys: (keyof ClassPatch)[]
  ): ClassPatch => {
    const committedRow = committedRowsRef.current.find(
      row => row.id === classId
    );
    if (!committedRow) return {};

    return Object.fromEntries(
      keys.map(key => [key, committedRow[key]])
    ) as ClassPatch;
  };

  const restoreCommitted = (classId: number, keys: (keyof ClassPatch)[]) => {
    const patch = committedPatch(classId, keys);
    setRows(current => applyPatch(current, classId, patch));
  };

  // Persist a patch for one class. Successful values become the new rollback
  // baseline; a failed request restores only the fields that request changed.
  const commit = async (classId: number, patch: ClassPatch) => {
    try {
      await classUpdate({ variables: { input: { classId, ...patch } } });
      committedRowsRef.current = applyPatch(
        committedRowsRef.current,
        classId,
        patch
      );
    } catch (mutationError) {
      restoreCommitted(classId, Object.keys(patch) as (keyof ClassPatch)[]);
      toast({
        title: t('Operations.Error', { ns: 'common' }),
        description:
          mutationError instanceof Error
            ? mutationError.message
            : t('Pages.Event.Settings.Classes.SaveError'),
        variant: 'error',
      });
    }
  };

  const updateLocal = (classId: number, patch: Partial<ClassRow>) => {
    setRows(current => applyPatch(current, classId, patch));
  };

  const handleLoadClassDefinitions = async () => {
    try {
      await loadClassDefinitions({ variables: { eventId } });
      const refreshed = await refetch();
      if (refreshed.data?.eventClasses) {
        setRows(refreshed.data.eventClasses);
        committedRowsRef.current = refreshed.data.eventClasses;
      }
      toast({
        title: t('Operations.Success', { ns: 'common' }),
        description: t('Pages.Event.Settings.Classes.LoadDefinitions.Success'),
      });
    } catch (mutationError) {
      toast({
        title: t('Operations.Error', { ns: 'common' }),
        description:
          mutationError instanceof Error
            ? mutationError.message
            : t('Pages.Event.Settings.Classes.LoadDefinitions.Error'),
        variant: 'error',
      });
    }
  };

  const sexOptions = [
    { value: 'B', label: t('Sex.B', { ns: 'common' }) },
    { value: 'M', label: t('Sex.M', { ns: 'common' }) },
    { value: 'F', label: t('Sex.F', { ns: 'common' }) },
  ];

  // `null` and `Default` mean the same thing, so the select only offers the
  // explicit modes; a stored null falls back to "Default".
  const resultListModeOptions = [
    {
      value: 'Default',
      label: t('Pages.Event.Settings.Classes.ResultListMode.Default'),
    },
    {
      value: 'Unordered',
      label: t('Pages.Event.Settings.Classes.ResultListMode.Unordered'),
    },
    {
      value: 'UnorderedNoTimes',
      label: t('Pages.Event.Settings.Classes.ResultListMode.UnorderedNoTimes'),
    },
  ];

  const startModeOptions = [
    { value: NONE, label: t('Pages.Event.Settings.Classes.StartMode.Inherit') },
    {
      value: 'StartList',
      label: t('Pages.Event.Settings.Classes.StartMode.StartList'),
    },
    {
      value: 'MassStart',
      label: t('Pages.Event.Settings.Classes.StartMode.MassStart'),
    },
    {
      value: 'PursuitStart',
      label: t('Pages.Event.Settings.Classes.StartMode.PursuitStart'),
    },
    {
      value: 'WaveStart',
      label: t('Pages.Event.Settings.Classes.StartMode.WaveStart'),
    },
    {
      value: 'FreeStart',
      label: t('Pages.Event.Settings.Classes.StartMode.FreeStart'),
    },
  ];

  return (
    <div className="min-w-0 w-full space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-semibold tracking-tight">
              {t('Pages.Event.Settings.Classes.Title')}
            </h2>
            <Experimental />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('Pages.Event.Settings.Classes.Description')}
          </p>
          {dataSource === null && (
            <p className="mt-1 text-sm text-muted-foreground">
              {t('Pages.Event.Settings.Classes.SourceHint')}
            </p>
          )}
          {dataSource && (
            <div className="mt-3">
              <ExternallyManagedNotice source={dataSource} subject="classes" />
            </div>
          )}
        </div>
        {canManage && (
          <Button
            type="button"
            className="gap-2 self-start sm:order-last"
            onClick={() => setEditing({ row: null })}
          >
            <Plus aria-hidden className="h-4 w-4" />
            {t('Pages.Event.Settings.Classes.Dialog.Add')}
          </Button>
        )}
        {canLoadClassDefinitions && (
          <Button
            type="button"
            variant="outline"
            className="gap-2 self-start"
            disabled={loadingClassDefinitions}
            onClick={() => setConfirmLoadOpen(true)}
          >
            <RefreshCw
              className={cn(
                'h-4 w-4',
                loadingClassDefinitions && 'animate-spin'
              )}
            />
            {t('Pages.Event.Settings.Classes.LoadDefinitions.Action', {
              provider: externalSourceLabel,
            })}
          </Button>
        )}
      </div>

      <AppDataTable<ClassRow>
        data={rows}
        isLoading={loading}
        error={error}
        columnCount={columnCount}
        emptyStateText={t('Pages.Event.Settings.Classes.Empty')}
        renderHeader={
          <TableHeader>
            <TableRow>
              <TableHead>
                {t('Pages.Event.Settings.Classes.Columns.Name')}
              </TableHead>
              <TableHead>
                {t('Pages.Event.Settings.Classes.Columns.CompetitorsCount')}
              </TableHead>
              <TableHead>
                {t('Pages.Event.Settings.Classes.Columns.MaxCompetitors')}
              </TableHead>
              <TableHead>
                {t('Pages.Event.Settings.Classes.Columns.BirthYearFrom')}
              </TableHead>
              <TableHead>
                {t('Pages.Event.Settings.Classes.Columns.BirthYearTo')}
              </TableHead>
              {isRelay && (
                <TableHead>
                  {t('Pages.Event.Settings.Classes.Columns.MinTeamMembers')}
                </TableHead>
              )}
              {isRelay && (
                <TableHead>
                  {t('Pages.Event.Settings.Classes.Columns.MaxTeamMembers')}
                </TableHead>
              )}
              <TableHead>
                {t('Pages.Event.Settings.Classes.Columns.Sex')}
              </TableHead>
              <TableHead>
                {t('Pages.Event.Settings.Classes.Columns.ResultListMode')}
              </TableHead>
              <TableHead>
                {t('Pages.Event.Settings.Classes.Columns.Fee')}
              </TableHead>
              <TableHead>
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex cursor-help items-center underline decoration-dotted underline-offset-4">
                        {t(
                          'Pages.Event.Settings.Classes.Columns.LateEntryFeeDisabled'
                        )}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top" sideOffset={6}>
                      {t(
                        'Pages.Event.Settings.Classes.LateEntryFeeDisabledTooltip'
                      )}
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </TableHead>
              <TableHead>
                {t('Pages.Event.Settings.Classes.Columns.StartMode')}
              </TableHead>
              <TableHead>
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex cursor-help items-center underline decoration-dotted underline-offset-4">
                        {t('Pages.Event.Settings.Classes.Columns.StartName')}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top" sideOffset={6}>
                      {t('Pages.Event.Settings.Classes.StartNameTooltip')}
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </TableHead>
              <TableHead>
                {t('Pages.Event.Settings.Classes.Columns.AwardedPlaces')}
              </TableHead>
              <TableHead>
                {t('Pages.Event.Settings.Classes.Columns.Actions')}
              </TableHead>
            </TableRow>
          </TableHeader>
        }
        renderRow={row => (
          <TableRow key={row.id}>
            <TableCell className="font-medium">{row.name}</TableCell>
            <TableCell>
              <span aria-label={`${row.name} competitorsCount`}>
                {row.competitorsCount ?? 0}
              </span>
            </TableCell>

            <TableCell>
              {(() => {
                const overCapacity =
                  row.competitorsCount !== null &&
                  row.maxNumberOfCompetitors !== null &&
                  row.competitorsCount > row.maxNumberOfCompetitors;
                return (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Input
                          type="number"
                          min={0}
                          aria-label={`${row.name} maxNumberOfCompetitors`}
                          placeholder={t('Pages.Event.Entries.Unlimited')}
                          value={row.maxNumberOfCompetitors ?? ''}
                          aria-invalid={overCapacity || undefined}
                          className={cn(
                            overCapacity &&
                              'border-warning bg-warning/10 focus-visible:ring-warning'
                          )}
                          onChange={e =>
                            updateLocal(row.id, {
                              maxNumberOfCompetitors: toIntOrNull(
                                e.target.value
                              ),
                            })
                          }
                          onBlur={e => {
                            const currentValue = toIntOrNull(e.target.value);
                            const err = validateMaxCompetitors(
                              currentValue,
                              row.competitorsCount
                            );
                            if (err) {
                              restoreCommitted(row.id, [
                                'maxNumberOfCompetitors',
                              ]);
                              toast({
                                title: t('Operations.Error', { ns: 'common' }),
                                description:
                                  err === 'belowCount'
                                    ? t(
                                        'Pages.Event.Settings.Classes.MaxCompetitorsErrorBelowCount',
                                        { count: row.competitorsCount }
                                      )
                                    : t(
                                        'Pages.Event.Settings.Classes.MaxCompetitorsErrorPositive'
                                      ),
                                variant: 'error',
                              });
                              return;
                            }
                            void commit(row.id, {
                              maxNumberOfCompetitors: currentValue,
                            });
                          }}
                        />
                      </TooltipTrigger>
                      {overCapacity && (
                        <TooltipContent side="top" sideOffset={6}>
                          {t(
                            'Pages.Event.Settings.Classes.MaxCompetitorsOverCapacityTooltip',
                            {
                              count: row.competitorsCount,
                            }
                          )}
                        </TooltipContent>
                      )}
                    </Tooltip>
                  </TooltipProvider>
                );
              })()}
            </TableCell>

            {/* Birth year from (earliest/oldest) ↔ maxAge */}
            {(() => {
              const birthYearFrom = ageToBirthYear(row.maxAge);
              const birthYearTo = ageToBirthYear(row.minAge);
              const formatErr = validateBirthYear(birthYearFrom);
              const rangeErr =
                birthYearFrom !== null &&
                birthYearTo !== null &&
                birthYearFrom > birthYearTo;
              const hasError = !!formatErr || rangeErr;
              return (
                <TableCell>
                  <Input
                    type="number"
                    aria-label={`${row.name} birthYearFrom`}
                    value={birthYearFrom ?? ''}
                    aria-invalid={hasError || undefined}
                    className={cn(
                      hasError &&
                        'border-destructive bg-live-soft focus-visible:ring-destructive'
                    )}
                    onChange={e =>
                      updateLocal(row.id, {
                        maxAge: birthYearToAge(e.target.value),
                      })
                    }
                    onBlur={e => {
                      const year = toIntOrNull(e.target.value);
                      if (validateBirthYear(year)) {
                        restoreCommitted(row.id, ['minAge', 'maxAge']);
                        toast({
                          title: t('Operations.Error', { ns: 'common' }),
                          description: t(
                            'Pages.Event.Settings.Classes.BirthYearInvalid'
                          ),
                          variant: 'error',
                        });
                        return;
                      }
                      const newMaxAge = year != null ? refYear - year : null;
                      if (
                        newMaxAge !== null &&
                        row.minAge !== null &&
                        newMaxAge < row.minAge
                      ) {
                        restoreCommitted(row.id, ['minAge', 'maxAge']);
                        toast({
                          title: t('Operations.Error', { ns: 'common' }),
                          description: t(
                            'Pages.Event.Settings.Classes.BirthYearRangeError'
                          ),
                          variant: 'error',
                        });
                        return;
                      }
                      void commit(row.id, {
                        minAge: row.minAge,
                        maxAge: newMaxAge,
                      });
                    }}
                  />
                </TableCell>
              );
            })()}

            {/* Birth year to (latest/youngest) ↔ minAge */}
            {(() => {
              const birthYearFrom = ageToBirthYear(row.maxAge);
              const birthYearTo = ageToBirthYear(row.minAge);
              const formatErr = validateBirthYear(birthYearTo);
              const rangeErr =
                birthYearFrom !== null &&
                birthYearTo !== null &&
                birthYearFrom > birthYearTo;
              const hasError = !!formatErr || rangeErr;
              return (
                <TableCell>
                  <Input
                    type="number"
                    aria-label={`${row.name} birthYearTo`}
                    value={birthYearTo ?? ''}
                    aria-invalid={hasError || undefined}
                    className={cn(
                      hasError &&
                        'border-destructive bg-live-soft focus-visible:ring-destructive'
                    )}
                    onChange={e =>
                      updateLocal(row.id, {
                        minAge: birthYearToAge(e.target.value),
                      })
                    }
                    onBlur={e => {
                      const year = toIntOrNull(e.target.value);
                      if (validateBirthYear(year)) {
                        restoreCommitted(row.id, ['minAge', 'maxAge']);
                        toast({
                          title: t('Operations.Error', { ns: 'common' }),
                          description: t(
                            'Pages.Event.Settings.Classes.BirthYearInvalid'
                          ),
                          variant: 'error',
                        });
                        return;
                      }
                      const newMinAge = year != null ? refYear - year : null;
                      if (
                        newMinAge !== null &&
                        row.maxAge !== null &&
                        newMinAge > row.maxAge
                      ) {
                        restoreCommitted(row.id, ['minAge', 'maxAge']);
                        toast({
                          title: t('Operations.Error', { ns: 'common' }),
                          description: t(
                            'Pages.Event.Settings.Classes.BirthYearRangeError'
                          ),
                          variant: 'error',
                        });
                        return;
                      }
                      void commit(row.id, {
                        minAge: newMinAge,
                        maxAge: row.maxAge,
                      });
                    }}
                  />
                </TableCell>
              );
            })()}

            {isRelay && (
              <TableCell>
                <Input
                  type="number"
                  aria-label={`${row.name} minTeamMembers`}
                  value={row.minTeamMembers ?? ''}
                  onChange={e =>
                    updateLocal(row.id, {
                      minTeamMembers: toIntOrNull(e.target.value),
                    })
                  }
                  onBlur={() => {
                    void commit(row.id, {
                      minTeamMembers: row.minTeamMembers,
                      maxTeamMembers: row.maxTeamMembers,
                    });
                  }}
                />
              </TableCell>
            )}

            {isRelay && (
              <TableCell>
                <Input
                  type="number"
                  aria-label={`${row.name} maxTeamMembers`}
                  value={row.maxTeamMembers ?? ''}
                  onChange={e =>
                    updateLocal(row.id, {
                      maxTeamMembers: toIntOrNull(e.target.value),
                    })
                  }
                  onBlur={() => {
                    void commit(row.id, {
                      minTeamMembers: row.minTeamMembers,
                      maxTeamMembers: row.maxTeamMembers,
                    });
                  }}
                />
              </TableCell>
            )}

            <TableCell>
              <Select
                value={row.sex ?? 'B'}
                options={sexOptions}
                onValueChange={value => {
                  updateLocal(row.id, { sex: value });
                  void commit(row.id, { sex: value });
                }}
              />
            </TableCell>

            <TableCell>
              <Select
                value={row.resultListMode ?? 'Default'}
                options={resultListModeOptions}
                onValueChange={value => {
                  updateLocal(row.id, { resultListMode: value });
                  void commit(row.id, { resultListMode: value });
                }}
              />
            </TableCell>

            <TableCell>
              <Input
                type="number"
                step="0.01"
                aria-label={`${row.name} fee`}
                value={row.fee ?? ''}
                onChange={e =>
                  updateLocal(row.id, { fee: toFeeOrNull(e.target.value) })
                }
                onBlur={() => {
                  void commit(row.id, { fee: row.fee });
                }}
              />
            </TableCell>

            <TableCell>
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <div className="flex items-center justify-center">
                      <Checkbox
                        aria-label={t(
                          'Pages.Event.Settings.Classes.LateEntryFeeDisabledAria',
                          {
                            name: row.name,
                          }
                        )}
                        checked={row.lateEntryFeeDisabled}
                        onCheckedChange={value => {
                          const next = value === true;
                          updateLocal(row.id, { lateEntryFeeDisabled: next });
                          void commit(row.id, { lateEntryFeeDisabled: next });
                        }}
                      />
                    </div>
                  </TooltipTrigger>
                  <TooltipContent side="top" sideOffset={6}>
                    {t(
                      'Pages.Event.Settings.Classes.LateEntryFeeDisabledTooltip'
                    )}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </TableCell>

            <TableCell>
              <Select
                value={row.startMode ?? NONE}
                options={startModeOptions}
                onValueChange={value => {
                  const next = value === NONE ? null : value;
                  updateLocal(row.id, { startMode: next });
                  void commit(row.id, { startMode: next });
                }}
              />
            </TableCell>

            <TableCell>
              <Input
                className="min-w-28"
                list="class-start-names"
                maxLength={191}
                autoComplete="off"
                aria-label={t('Pages.Event.Settings.Classes.StartNameAria', {
                  name: row.name,
                })}
                value={row.startName ?? ''}
                onChange={e =>
                  updateLocal(row.id, { startName: e.target.value })
                }
                onBlur={e => {
                  const startName = e.target.value.trim() || null;
                  updateLocal(row.id, { startName });
                  if (
                    startName ===
                    committedPatch(row.id, ['startName']).startName
                  )
                    return;
                  void commit(row.id, { startName });
                }}
              />
            </TableCell>

            <TableCell>
              <Input
                type="number"
                aria-label={`${row.name} awardedPlaces`}
                value={row.awardedPlaces ?? ''}
                onChange={e =>
                  updateLocal(row.id, {
                    awardedPlaces: toIntOrNull(e.target.value),
                  })
                }
                onBlur={() => {
                  void commit(row.id, { awardedPlaces: row.awardedPlaces });
                }}
              />
            </TableCell>

            <TableCell className="whitespace-nowrap">
              <div className="flex flex-nowrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-2"
                  disabled={row.startMode === 'FreeStart'}
                  onClick={() => setStartTimesClass(row)}
                >
                  <Clock className="h-4 w-4" />
                  {t('Pages.Event.Settings.Classes.StartTimes.Open')}
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 w-8 shrink-0 p-0"
                      disabled={deletingClass}
                      aria-label={t(
                        'Pages.Event.Settings.Classes.ActionsMenu',
                        { name: row.name }
                      )}
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {canManage && (
                      <DropdownMenuItem onSelect={() => setEditing({ row })}>
                        <Pencil className="h-4 w-4" />
                        {t('Pages.Event.Settings.Classes.Dialog.Edit')}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      className="text-destructive focus:text-destructive"
                      onSelect={() => setDeleteTarget(row)}
                    >
                      <Trash2 className="h-4 w-4" />
                      {t('Pages.Event.Settings.Classes.Delete.Action')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </TableCell>
          </TableRow>
        )}
      />

      {/* Names already in use, so one start is not spelled in two ways. */}
      <datalist id="class-start-names">
        {startNames.map(name => (
          <option key={name} value={name} />
        ))}
      </datalist>

      {editing && (
        <ClassDialog
          eventId={eventId}
          isRelay={isRelay}
          row={editing.row}
          classes={rows}
          options={{
            sex: sexOptions,
            resultListMode: resultListModeOptions,
            startMode: startModeOptions,
          }}
          onClose={() => setEditing(null)}
          onSaved={refetch}
          onDelete={row => {
            setEditing(null);
            setDeleteTarget(row);
          }}
        />
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={open => {
          if (!open) setDeleteTarget(null);
        }}
        title={t('Pages.Event.Settings.Classes.Delete.Title', {
          name: deleteTarget?.name ?? '',
        })}
        description={t('Pages.Event.Settings.Classes.Delete.Description')}
        confirmText={t('Pages.Event.Settings.Classes.Delete.Confirm')}
        cancelText={t('Operations.Cancel', { ns: 'common' })}
        variant="destructive"
        onConfirm={() => {
          void handleDelete();
        }}
      />
      <ClassStartTimesDialog
        t={t}
        classId={startTimesClass?.id ?? null}
        className={startTimesClass?.name ?? ''}
        timezone={timezone}
        startWindowFrom={startTimesClass?.startWindowFrom ?? null}
        startWindowTo={startTimesClass?.startWindowTo ?? null}
        open={startTimesClass !== null}
        onOpenChange={open => {
          if (!open) setStartTimesClass(null);
        }}
      />
      <ConfirmDialog
        open={confirmLoadOpen}
        onOpenChange={setConfirmLoadOpen}
        title={t('Pages.Event.Settings.Classes.LoadDefinitions.ConfirmTitle')}
        description={t(
          'Pages.Event.Settings.Classes.LoadDefinitions.ConfirmDescription'
        )}
        confirmText={t(
          'Pages.Event.Settings.Classes.LoadDefinitions.ConfirmButton'
        )}
        cancelText={t('Operations.Cancel', { ns: 'common' })}
        onConfirm={() => {
          setConfirmLoadOpen(false);
          void handleLoadClassDefinitions();
        }}
      />
    </div>
  );
};
