import { useMutation, useQuery } from '@apollo/client/react';
import { Loader2, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Checkbox } from '@/components/atoms';
import { ConfirmDialog } from '@/components/molecules';
import { Alert } from '@/components/organisms';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ApiErrorAlert } from '@/pages/Organizer/OrganizerParts';
import { toast } from '@/utils/toast';

import { ControlDialog } from './ControlDialog';
import {
  controlFormInput,
  controlFormValues,
  type ControlRow,
  type CourseRow,
} from './course-form';
import { CourseDialog } from './CourseDialog';
import {
  CONTROL_DELETE,
  CONTROL_UPDATE,
  COURSE_DELETE,
  EVENT_COURSES,
  type CourseEditResult,
  type EventCoursesData,
} from './courses.gql';

const K = 'Pages.Event.Settings.CourseEditor';

type Editing =
  | { kind: 'course'; row: CourseRow | null }
  | { kind: 'control'; row: ControlRow | null };
type Deleting =
  { kind: 'course'; row: CourseRow } | { kind: 'control'; row: ControlRow };

/** Courses and controls of an event whose data source is OFeed. */
export function CoursesSettingsTab({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const { data, error, refetch } = useQuery<EventCoursesData>(EVENT_COURSES, {
    variables: { eventId },
    // Classes are edited in the next tab.
    fetchPolicy: 'cache-and-network',
  });
  const [updateControl] = useMutation<{ controlUpdate: CourseEditResult }>(
    CONTROL_UPDATE
  );
  const [deleteControl] = useMutation<{ controlDelete: CourseEditResult }>(
    CONTROL_DELETE
  );
  const [deleteCourse] = useMutation<{ courseDelete: CourseEditResult }>(
    COURSE_DELETE
  );
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<Deleting | null>(null);
  const [savingRadio, setSavingRadio] = useState(false);

  if (!data) {
    return error ? (
      <ApiErrorAlert error={error} title={t(`${K}.LoadError`)} />
    ) : (
      <div role="status" className="flex justify-center py-12">
        <Loader2 aria-hidden className="h-6 w-6 animate-spin text-ink-muted" />
        <span className="sr-only">{t(`${K}.Loading`)}</span>
      </div>
    );
  }

  const { controls, courses } = data.eventCourses;
  const classes = [...(data.eventClasses ?? [])].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true })
  );
  const classNames = new Map(classes.map(({ id, name }) => [id, name]));
  const assigned = new Set(courses.flatMap(course => course.classIds));
  const withoutCourse = classes.filter(({ id }) => !assigned.has(id));

  const announce = async (
    result: CourseEditResult | undefined,
    title: string
  ) => {
    // The change is saved even when the tables cannot be refreshed.
    await refetch().catch(() => undefined);
    const count = result?.updatedCompetitors ?? 0;
    toast({
      title,
      variant: 'success',
      ...(count > 0 ? { description: t(`${K}.Reevaluated`, { count }) } : {}),
    });
  };
  const fail = (cause: unknown, title: string) =>
    toast({
      title,
      variant: 'error',
      ...(cause instanceof Error ? { description: cause.message } : {}),
    });

  const toggleRadio = async (control: ControlRow, radio: boolean) => {
    setSavingRadio(true);
    try {
      const { data: saved } = await updateControl({
        variables: {
          input: {
            eventId,
            controlId: control.id,
            ...controlFormInput({ ...controlFormValues(control), radio }),
          },
        },
      });
      await announce(saved?.controlUpdate, t(`${K}.Controls.Saved`));
    } catch (cause: unknown) {
      fail(cause, t(`${K}.SaveError`));
    } finally {
      setSavingRadio(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleting(null);
    setEditing(null);
    try {
      const result =
        deleting.kind === 'course'
          ? (
              await deleteCourse({
                variables: { eventId, courseId: deleting.row.id },
              })
            ).data?.courseDelete
          : (
              await deleteControl({
                variables: { eventId, controlId: deleting.row.id },
              })
            ).data?.controlDelete;
      await announce(result, t(`${K}.Deleted`));
    } catch (cause: unknown) {
      fail(cause, t(`${K}.DeleteError`));
    }
  };

  const metres = (value: number | null) =>
    value === null ? '–' : `${Math.round(value)} m`;
  const list = (values: string[], separator = ', ') =>
    values.length > 0 ? values.join(separator) : '–';

  return (
    <div className="min-w-0 space-y-6">
      {withoutCourse.length > 0 ? (
        <Alert severity="warning" variant="outlined">
          {t(`${K}.ClassesWithoutCourse`, {
            classes: withoutCourse.map(({ name }) => name).join(', '),
          })}
        </Alert>
      ) : null}

      <Card>
        <CardHeader className="flex-col gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <CardTitle>{t(`${K}.Courses.Title`)}</CardTitle>
            <CardDescription>{t(`${K}.Courses.Text`)}</CardDescription>
          </div>
          <Button
            type="button"
            className="self-start"
            onClick={() => setEditing({ kind: 'course', row: null })}
          >
            <Plus aria-hidden className="h-4 w-4" />
            {t(`${K}.Courses.Add`)}
          </Button>
        </CardHeader>
        <CardContent>
          {courses.length === 0 ? (
            <p className="text-sm text-ink-muted">{t(`${K}.Courses.Empty`)}</p>
          ) : (
            <Table aria-label={t(`${K}.Courses.Title`)}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t(`${K}.Courses.Name`)}</TableHead>
                  <TableHead>{t(`${K}.Courses.Classes`)}</TableHead>
                  <TableHead className="text-right">
                    {t(`${K}.Courses.LengthColumn`)}
                  </TableHead>
                  <TableHead className="text-right">
                    {t(`${K}.Courses.ClimbColumn`)}
                  </TableHead>
                  <TableHead>{t(`${K}.Courses.Controls`)}</TableHead>
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {courses.map(course => (
                  <TableRow key={course.id}>
                    <TableCell className="font-medium">{course.name}</TableCell>
                    <TableCell>
                      {list(
                        classes
                          .filter(({ id }) => course.classIds.includes(id))
                          .map(({ id }) => classNames.get(id) ?? '')
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {metres(course.length)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">
                      {metres(course.climb)}
                    </TableCell>
                    <TableCell className="min-w-60 tabular-nums">
                      {list(course.controlCodes, ' – ')}
                    </TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t(`${K}.Courses.EditTitle`, {
                          name: course.name,
                        })}
                        onClick={() =>
                          setEditing({ kind: 'course', row: course })
                        }
                      >
                        <Pencil aria-hidden className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-col gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <CardTitle>{t(`${K}.Controls.Title`)}</CardTitle>
            <CardDescription>{t(`${K}.Controls.Text`)}</CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            className="self-start"
            onClick={() => setEditing({ kind: 'control', row: null })}
          >
            <Plus aria-hidden className="h-4 w-4" />
            {t(`${K}.Controls.Add`)}
          </Button>
        </CardHeader>
        <CardContent>
          {controls.length === 0 ? (
            <p className="text-sm text-ink-muted">{t(`${K}.Controls.Empty`)}</p>
          ) : (
            <Table aria-label={t(`${K}.Controls.Title`)}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t(`${K}.Controls.Code`)}</TableHead>
                  <TableHead>{t(`${K}.Controls.AlternativeCode`)}</TableHead>
                  <TableHead>{t(`${K}.Controls.Radio`)}</TableHead>
                  <TableHead>{t(`${K}.Controls.Name`)}</TableHead>
                  <TableHead>{t(`${K}.Courses.Title`)}</TableHead>
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {controls.map(control => (
                  <TableRow key={control.id}>
                    <TableCell className="font-medium tabular-nums">
                      {control.code}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {control.alternativeCode ?? '–'}
                    </TableCell>
                    <TableCell>
                      <Checkbox
                        aria-label={t(`${K}.Controls.RadioAria`, {
                          code: control.code,
                        })}
                        checked={control.radio}
                        disabled={savingRadio}
                        onCheckedChange={value =>
                          void toggleRadio(control, value === true)
                        }
                      />
                    </TableCell>
                    <TableCell>{control.name ?? '–'}</TableCell>
                    <TableCell>{list(control.courseNames)}</TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t(`${K}.Controls.EditTitle`, {
                          code: control.code,
                        })}
                        onClick={() =>
                          setEditing({ kind: 'control', row: control })
                        }
                      >
                        <Pencil aria-hidden className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {editing?.kind === 'course' ? (
        <CourseDialog
          eventId={eventId}
          row={editing.row}
          courses={courses}
          controls={controls}
          classes={classes}
          onClose={() => setEditing(null)}
          onSaved={result => announce(result, t(`${K}.Courses.Saved`))}
          onDelete={row => setDeleting({ kind: 'course', row })}
        />
      ) : null}
      {editing?.kind === 'control' ? (
        <ControlDialog
          eventId={eventId}
          row={editing.row}
          controls={controls}
          onClose={() => setEditing(null)}
          onSaved={result => announce(result, t(`${K}.Controls.Saved`))}
          onDelete={row => setDeleting({ kind: 'control', row })}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={open => {
          if (!open) setDeleting(null);
        }}
        title={
          deleting?.kind === 'control'
            ? t(`${K}.Controls.DeleteTitle`, { code: deleting.row.code })
            : t(`${K}.Courses.DeleteTitle`, { name: deleting?.row.name ?? '' })
        }
        description={t(`${K}.DeleteText`)}
        confirmText={t(`${K}.Delete`)}
        cancelText={t('Operations.Cancel', { ns: 'common' })}
        variant="destructive"
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
