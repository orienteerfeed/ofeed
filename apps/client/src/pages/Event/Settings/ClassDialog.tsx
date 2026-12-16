import { gql } from '@apollo/client';
import { useMutation } from '@apollo/client/react';
import { useForm, useStore } from '@tanstack/react-form';
import { Loader2, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Checkbox, Input, Select, type SelectOption } from '@/components/atoms';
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
import { ApiErrorAlert } from '@/pages/Organizer/OrganizerParts';
import { toast } from '@/utils/toast';

import {
  classFormInput,
  classFormValues,
  validateClassForm,
  type ClassFormErrors,
  type ClassFormValues,
  type ClassRow,
} from './class-form';
import { CLASS_UPDATE } from './classes.gql';

export const CLASS_CREATE = gql`
  mutation ClassCreate($input: CreateClassInput!) {
    classCreate(input: $input) {
      id
    }
  }
`;

const K = 'Pages.Event.Settings.Classes';

export interface ClassDialogProps {
  eventId: string;
  isRelay: boolean;
  /** Null creates a new class. */
  row: ClassRow | null;
  classes: ClassRow[];
  options: {
    sex: SelectOption[];
    resultListMode: SelectOption[];
    startMode: SelectOption[];
  };
  onClose: () => void;
  onSaved: () => Promise<unknown>;
  onDelete: (row: ClassRow) => void;
}

/** Creates or edits a class of an event whose data source is OFeed. */
export function ClassDialog({
  eventId,
  isRelay,
  row,
  classes,
  options,
  onClose,
  onSaved,
  onDelete,
}: ClassDialogProps) {
  const { t } = useTranslation();
  const [year] = useState(() => new Date().getFullYear());
  const [failure, setFailure] = useState<unknown>(null);
  const [attempted, setAttempted] = useState(false);
  const [create] = useMutation(CLASS_CREATE);
  const [update] = useMutation(CLASS_UPDATE);

  const validate = (values: ClassFormValues): ClassFormErrors =>
    validateClassForm(values, {
      year,
      isRelay,
      competitorsCount: row?.competitorsCount ?? null,
      savedLimit: row?.maxNumberOfCompetitors ?? null,
      otherNames: classes
        .filter(other => other.id !== row?.id)
        .map(other => other.name),
    });

  const form = useForm({
    defaultValues: classFormValues(row, year),
    onSubmit: async ({ value }) => {
      setFailure(null);
      const input = classFormInput(value, { year, isRelay });
      try {
        if (row)
          await update({ variables: { input: { classId: row.id, ...input } } });
        else await create({ variables: { input: { eventId, ...input } } });
      } catch (error: unknown) {
        setFailure(error);
        return;
      }
      // The class is saved even when the table cannot be refreshed.
      await onSaved().catch(() => undefined);
      toast({
        title: t(`${K}.Dialog.${row ? 'Updated' : 'Created'}`, {
          name: input.name,
        }),
        variant: 'success',
      });
      onClose();
    },
  });
  const values = useStore(form.store, state => state.values);
  const saving = useStore(form.store, state => state.isSubmitting);
  const errors = attempted ? validate(values) : {};

  const submit = () => {
    setAttempted(true);
    const invalid = Object.keys(validate(form.state.values))[0];
    if (invalid) {
      document.getElementById(`class-${invalid}`)?.focus();
      return;
    }
    void form.handleSubmit();
  };

  const field = (
    key: keyof ClassFormValues,
    label: string,
    control: ReactNode,
    hint?: string
  ) => (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={`class-${key}`}>{label}</Label>
      {control}
      {errors[key] ? (
        <p
          id={`class-${key}-error`}
          role="alert"
          className="text-sm text-destructive"
        >
          {t(`${K}.Dialog.Errors.${errors[key]}`, {
            count: row?.competitorsCount ?? 0,
          })}
        </p>
      ) : hint ? (
        <p id={`class-${key}-hint`} className="text-xs text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );

  type TextKey = Exclude<keyof ClassFormValues, 'lateEntryFeeDisabled'>;
  const input = (
    key: TextKey,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
    hint?: string
  ) =>
    field(
      key,
      label,
      <Input
        id={`class-${key}`}
        autoComplete="off"
        value={values[key]}
        disabled={saving}
        aria-invalid={errors[key] !== undefined || undefined}
        aria-describedby={
          errors[key]
            ? `class-${key}-error`
            : hint
              ? `class-${key}-hint`
              : undefined
        }
        onChange={event => form.setFieldValue(key, event.target.value)}
        {...props}
      />,
      hint
    );
  const select = (key: TextKey, label: string, choices: SelectOption[]) =>
    field(
      key,
      label,
      <Select
        id={`class-${key}`}
        value={values[key]}
        options={choices}
        disabled={saving}
        onValueChange={value => form.setFieldValue(key, value)}
      />
    );
  const numeric = { inputMode: 'numeric' } as const;

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {row
              ? t(`${K}.Dialog.EditTitle`, { name: row.name })
              : t(`${K}.Dialog.CreateTitle`)}
          </DialogTitle>
          <DialogDescription>
            {t(`${K}.Dialog.${row ? 'EditText' : 'CreateText'}`)}
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-5"
          noValidate
          onSubmit={event => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="grid items-start gap-4 sm:grid-cols-2">
            {input(
              'name',
              t(`${K}.Columns.Name`),
              { autoFocus: true, required: true },
              t(`${K}.Dialog.NameHint`)
            )}
            {select('sex', t(`${K}.Columns.Sex`), options.sex)}
            {input('birthYearFrom', t(`${K}.Columns.BirthYearFrom`), {
              ...numeric,
              maxLength: 4,
            })}
            {input('birthYearTo', t(`${K}.Columns.BirthYearTo`), {
              ...numeric,
              maxLength: 4,
            })}
            {input('maxCompetitors', t(`${K}.Columns.MaxCompetitors`), {
              ...numeric,
              placeholder: t('Pages.Event.Entries.Unlimited'),
            })}
            {input('fee', t(`${K}.Columns.Fee`), { inputMode: 'decimal' })}
            {isRelay
              ? input(
                  'minTeamMembers',
                  t(`${K}.Columns.MinTeamMembers`),
                  numeric
                )
              : null}
            {isRelay
              ? input(
                  'maxTeamMembers',
                  t(`${K}.Columns.MaxTeamMembers`),
                  numeric
                )
              : null}
            {select(
              'startMode',
              t(`${K}.Columns.StartMode`),
              options.startMode
            )}
            {input(
              'startName',
              t(`${K}.Columns.StartName`),
              { list: 'class-start-names', maxLength: 191 },
              t(`${K}.Dialog.StartNameHint`)
            )}
            {select(
              'resultListMode',
              t(`${K}.Columns.ResultListMode`),
              options.resultListMode
            )}
            {input('awardedPlaces', t(`${K}.Columns.AwardedPlaces`), numeric)}
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="class-lateEntryFeeDisabled"
              checked={values.lateEntryFeeDisabled}
              disabled={saving}
              onCheckedChange={value =>
                form.setFieldValue('lateEntryFeeDisabled', value === true)
              }
            />
            <Label htmlFor="class-lateEntryFeeDisabled">
              {t(`${K}.LateEntryFeeDisabledTooltip`)}
            </Label>
          </div>

          {failure ? (
            <ApiErrorAlert error={failure} title={t(`${K}.SaveError`)} />
          ) : null}

          <DialogFooter className="gap-2 sm:space-x-0">
            {row ? (
              <Button
                type="button"
                variant="outline"
                className="text-destructive hover:text-destructive sm:mr-auto"
                disabled={saving}
                onClick={() => onDelete(row)}
              >
                <Trash2 aria-hidden className="h-4 w-4" />
                {t(`${K}.Delete.Action`)}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={onClose}
            >
              {t('Operations.Cancel', { ns: 'common' })}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? (
                <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
              ) : null}
              {t(`Operations.${row ? 'Save' : 'Create'}`, { ns: 'common' })}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
