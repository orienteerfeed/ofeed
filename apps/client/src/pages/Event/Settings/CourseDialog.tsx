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
import { Textarea } from '@/components/ui/textarea';
import { ApiErrorAlert } from '@/pages/Organizer/OrganizerParts';

import {
  courseFormInput,
  courseFormValues,
  newControlCodes,
  parseControlCodes,
  validateCourseForm,
  type ControlRow,
  type CourseClass,
  type CourseFormErrors,
  type CourseFormValues,
  type CourseRow,
} from './course-form';
import { EditDialogFooter, FormField } from './CourseFormParts';
import {
  COURSE_CREATE,
  COURSE_UPDATE,
  type CourseEditResult,
} from './courses.gql';

const K = 'Pages.Event.Settings.CourseEditor';

interface CourseDialogProps {
  eventId: string;
  /** Null creates a new course. */
  row: CourseRow | null;
  courses: CourseRow[];
  controls: ControlRow[];
  classes: CourseClass[];
  onClose: () => void;
  onSaved: (result: CourseEditResult | undefined) => Promise<void>;
  onDelete: (row: CourseRow) => void;
}

export function CourseDialog({
  eventId,
  row,
  courses,
  controls,
  classes,
  onClose,
  onSaved,
  onDelete,
}: CourseDialogProps) {
  const { t } = useTranslation();
  const [failure, setFailure] = useState<unknown>(null);
  const [attempted, setAttempted] = useState(false);
  const [create] = useMutation<{ courseCreate: CourseEditResult }>(
    COURSE_CREATE
  );
  const [update] = useMutation<{ courseUpdate: CourseEditResult }>(
    COURSE_UPDATE
  );
  const others = courses.filter(other => other.id !== row?.id);
  const validate = (values: CourseFormValues): CourseFormErrors =>
    validateCourseForm(values, {
      otherNames: others.map(other => other.name),
      controls,
    });

  const form = useForm({
    defaultValues: courseFormValues(row),
    onSubmit: async ({ value }) => {
      setFailure(null);
      const input = { eventId, ...courseFormInput(value) };
      let result: CourseEditResult | undefined;
      try {
        result = row
          ? (
              await update({
                variables: { input: { ...input, courseId: row.id } },
              })
            ).data?.courseUpdate
          : (await create({ variables: { input } })).data?.courseCreate;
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
  const errors = attempted ? validate(values) : {};
  const errorText = (key: keyof CourseFormErrors) => {
    const error = errors[key];
    return error && t(`${K}.Errors.${error.key}`, { codes: error.codes ?? '' });
  };

  const submit = () => {
    setAttempted(true);
    const [invalid] = Object.keys(validate(form.state.values));
    if (invalid) {
      document.getElementById(`course-${invalid}`)?.focus();
      return;
    }
    void form.handleSubmit();
  };

  const field = (key: 'name' | 'length' | 'climb') => ({
    id: `course-${key}`,
    autoComplete: 'off',
    value: values[key],
    disabled: saving,
    'aria-invalid': errors[key] !== undefined || undefined,
    'aria-describedby': errors[key] ? `course-${key}-note` : undefined,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
      form.setFieldValue(key, event.target.value),
  });
  const created = newControlCodes(values.controls, controls);
  const otherCourse = (classId: number) =>
    others.find(course => course.classIds.includes(classId))?.name;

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
              ? t(`${K}.Courses.EditTitle`, { name: row.name })
              : t(`${K}.Courses.CreateTitle`)}
          </DialogTitle>
          <DialogDescription>{t(`${K}.Courses.DialogText`)}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-5"
          noValidate
          onSubmit={event => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="grid items-start gap-4 sm:grid-cols-[2fr_1fr_1fr]">
            <FormField
              id="course-name"
              label={t(`${K}.Courses.Name`)}
              error={errorText('name')}
            >
              <Input {...field('name')} autoFocus required />
            </FormField>
            <FormField
              id="course-length"
              label={t(`${K}.Courses.Length`)}
              error={errorText('length')}
            >
              <Input {...field('length')} inputMode="numeric" />
            </FormField>
            <FormField
              id="course-climb"
              label={t(`${K}.Courses.Climb`)}
              error={errorText('climb')}
            >
              <Input {...field('climb')} inputMode="numeric" />
            </FormField>
          </div>

          <FormField
            id="course-controls"
            label={t(`${K}.Courses.Controls`)}
            error={errorText('controls')}
            hint={
              <>
                <p>{t(`${K}.Courses.ControlsHint`)}</p>
                <p className="mt-1 font-medium text-ink">
                  {t(`${K}.Courses.ControlsCount`, {
                    count: parseControlCodes(values.controls).length,
                  })}
                  {created.length > 0
                    ? ` · ${t(`${K}.Courses.NewControls`, { codes: created.join(', ') })}`
                    : null}
                </p>
              </>
            }
          >
            <Textarea
              id="course-controls"
              rows={3}
              className="tabular-nums"
              spellCheck={false}
              value={values.controls}
              disabled={saving}
              aria-invalid={errors.controls !== undefined || undefined}
              aria-describedby="course-controls-note"
              onChange={event =>
                form.setFieldValue('controls', event.target.value)
              }
            />
          </FormField>

          <fieldset className="min-w-0 space-y-2">
            <legend className="text-sm font-medium">
              {t(`${K}.Courses.Classes`)}
            </legend>
            {classes.length === 0 ? (
              <p className="text-sm text-ink-muted">
                {t(`${K}.Courses.NoClasses`)}
              </p>
            ) : (
              <>
                <p className="text-xs text-ink-muted">
                  {t(`${K}.Courses.ClassesHint`)}
                </p>
                <div className="grid max-h-52 grid-cols-2 gap-x-4 gap-y-2 overflow-y-auto rounded-md border border-line p-3 sm:grid-cols-3">
                  {classes.map(({ id, name }) => {
                    const other = otherCourse(id);
                    return (
                      <div key={id} className="flex min-w-0 items-center gap-2">
                        <Checkbox
                          id={`course-class-${id}`}
                          checked={values.classIds.includes(id)}
                          disabled={saving}
                          onCheckedChange={value =>
                            form.setFieldValue('classIds', current =>
                              value === true
                                ? [...current, id]
                                : current.filter(item => item !== id)
                            )
                          }
                        />
                        <Label
                          htmlFor={`course-class-${id}`}
                          className="min-w-0 truncate"
                          title={other ? `${name} (${other})` : name}
                        >
                          {name}
                          {other ? (
                            <span className="font-normal text-ink-muted">
                              {' '}
                              ({other})
                            </span>
                          ) : null}
                        </Label>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </fieldset>

          {failure ? (
            <ApiErrorAlert error={failure} title={t(`${K}.SaveError`)} />
          ) : null}

          <EditDialogFooter
            isNew={row === null}
            saving={saving}
            deleteBlocked={
              row && row.classIds.length > 0
                ? t(`${K}.Courses.DeleteBlocked`)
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
