import { useMutation } from '@apollo/client/react';
import { useForm, useStore } from '@tanstack/react-form';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Checkbox, Input } from '@/components/atoms';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { ApiErrorAlert } from '@/pages/Organizer/OrganizerParts';

import {
  controlFormInput,
  controlFormValues,
  validateControlForm,
  type ControlFormErrors,
  type ControlRow,
} from './course-form';
import { EditDialogFooter, FormField } from './CourseFormParts';
import {
  CONTROL_CREATE,
  CONTROL_UPDATE,
  type CourseEditResult,
} from './courses.gql';

const K = 'Pages.Event.Settings.CourseEditor';

interface ControlDialogProps {
  eventId: string;
  /** Null creates a new control. */
  row: ControlRow | null;
  controls: ControlRow[];
  onClose: () => void;
  onSaved: (result: CourseEditResult | undefined) => Promise<void>;
  onDelete: (row: ControlRow) => void;
}

export function ControlDialog({
  eventId,
  row,
  controls,
  onClose,
  onSaved,
  onDelete,
}: ControlDialogProps) {
  const { t } = useTranslation();
  const [failure, setFailure] = useState<unknown>(null);
  const [attempted, setAttempted] = useState(false);
  const [create] = useMutation<{ controlCreate: CourseEditResult }>(
    CONTROL_CREATE
  );
  const [update] = useMutation<{ controlUpdate: CourseEditResult }>(
    CONTROL_UPDATE
  );
  const others = controls.filter(other => other.id !== row?.id);

  const form = useForm({
    defaultValues: controlFormValues(row),
    onSubmit: async ({ value }) => {
      setFailure(null);
      const input = { eventId, ...controlFormInput(value) };
      let result: CourseEditResult | undefined;
      try {
        result = row
          ? (
              await update({
                variables: { input: { ...input, controlId: row.id } },
              })
            ).data?.controlUpdate
          : (await create({ variables: { input } })).data?.controlCreate;
      } catch (error: unknown) {
        setFailure(error);
        return;
      }
      await onSaved(result);
      onClose();
    },
  });
  const values = useStore(form.store, state => state.values);
  const saving = useStore(form.store, state => state.isSubmitting);
  const errors: ControlFormErrors = attempted
    ? validateControlForm(values, others)
    : {};

  const submit = () => {
    setAttempted(true);
    const [invalid] = Object.keys(
      validateControlForm(form.state.values, others)
    );
    if (invalid) {
      document.getElementById(`control-${invalid}`)?.focus();
      return;
    }
    void form.handleSubmit();
  };

  const input = (
    key: 'code' | 'alternativeCode' | 'name',
    label: string,
    hint: string | null,
    props: React.ComponentProps<typeof Input> = {}
  ) => (
    <FormField
      id={`control-${key}`}
      label={label}
      hint={hint}
      error={errors[key] && t(`${K}.Errors.${errors[key]}`)}
    >
      <Input
        id={`control-${key}`}
        autoComplete="off"
        value={values[key]}
        disabled={saving}
        aria-invalid={errors[key] !== undefined || undefined}
        aria-describedby={
          errors[key] || hint ? `control-${key}-note` : undefined
        }
        onChange={event => form.setFieldValue(key, event.target.value)}
        {...props}
      />
    </FormField>
  );
  const numeric = { inputMode: 'numeric', maxLength: 9 } as const;

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {row
              ? t(`${K}.Controls.EditTitle`, { code: row.code })
              : t(`${K}.Controls.CreateTitle`)}
          </DialogTitle>
          <DialogDescription>{t(`${K}.Controls.DialogText`)}</DialogDescription>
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
              'code',
              t(`${K}.Controls.Code`),
              row ? t(`${K}.Controls.CodeHint`) : null,
              { ...numeric, autoFocus: true, required: true }
            )}
            {input(
              'alternativeCode',
              t(`${K}.Controls.AlternativeCode`),
              t(`${K}.Controls.AlternativeCodeHint`),
              numeric
            )}
          </div>
          {input('name', t(`${K}.Controls.Name`), null)}
          <div className="flex items-start gap-2">
            <Checkbox
              id="control-radio"
              className="mt-0.5"
              checked={values.radio}
              disabled={saving}
              aria-describedby="control-radio-note"
              onCheckedChange={value =>
                form.setFieldValue('radio', value === true)
              }
            />
            <div className="space-y-1">
              <Label htmlFor="control-radio">{t(`${K}.Controls.Radio`)}</Label>
              <p id="control-radio-note" className="text-xs text-ink-muted">
                {t(`${K}.Controls.RadioHint`)}
              </p>
            </div>
          </div>

          {failure ? (
            <ApiErrorAlert error={failure} title={t(`${K}.SaveError`)} />
          ) : null}

          <EditDialogFooter
            isNew={row === null}
            saving={saving}
            deleteBlocked={
              row && row.courseNames.length > 0
                ? t(`${K}.Controls.DeleteBlocked`, {
                    courses: row.courseNames.join(', '),
                  })
                : null
            }
            onCancel={onClose}
            onDelete={() => row && onDelete(row)}
          />
        </form>
      </DialogContent>
    </Dialog>
  );
}
