import {
  CONTROL_CODE_PATTERN,
  CONTROL_NAME_MAX_LENGTH,
  COURSE_MAX_CONTROLS,
  COURSE_NAME_MAX_LENGTH,
} from '@repo/shared';

export interface ControlRow {
  id: number;
  code: string;
  alternativeCode: string | null;
  name: string | null;
  radio: boolean;
  courseNames: string[];
}

export interface CourseRow {
  id: number;
  name: string;
  length: number | null;
  climb: number | null;
  controlCodes: string[];
  classIds: number[];
}

export interface CourseClass {
  id: number;
  name: string;
}

// ─── Control ────────────────────────────────────────────────────────────────

export interface ControlFormValues {
  code: string;
  alternativeCode: string;
  name: string;
  radio: boolean;
}

export type ControlFormError =
  'CodeRequired' | 'CodeInvalid' | 'CodeTaken' | 'SameCode' | 'NameTooLong';
export type ControlFormErrors = Partial<
  Record<'code' | 'alternativeCode' | 'name', ControlFormError>
>;

export const controlFormValues = (
  row: ControlRow | null
): ControlFormValues => ({
  code: row?.code ?? '',
  alternativeCode: row?.alternativeCode ?? '',
  name: row?.name ?? '',
  radio: row?.radio ?? false,
});

export function validateControlForm(
  values: ControlFormValues,
  others: readonly ControlRow[]
): ControlFormErrors {
  const errors: ControlFormErrors = {};
  const taken = new Set(
    others.flatMap(({ code, alternativeCode }) =>
      alternativeCode ? [code, alternativeCode] : [code]
    )
  );
  const code = values.code.trim();
  const alternativeCode = values.alternativeCode.trim();
  if (!code) errors.code = 'CodeRequired';
  else if (!CONTROL_CODE_PATTERN.test(code)) errors.code = 'CodeInvalid';
  else if (taken.has(code)) errors.code = 'CodeTaken';

  if (alternativeCode) {
    if (!CONTROL_CODE_PATTERN.test(alternativeCode))
      errors.alternativeCode = 'CodeInvalid';
    else if (alternativeCode === code) errors.alternativeCode = 'SameCode';
    else if (taken.has(alternativeCode)) errors.alternativeCode = 'CodeTaken';
  }
  if (values.name.trim().length > CONTROL_NAME_MAX_LENGTH)
    errors.name = 'NameTooLong';
  return errors;
}

export const controlFormInput = (values: ControlFormValues) => ({
  code: values.code.trim(),
  alternativeCode: values.alternativeCode.trim() || null,
  name: values.name.trim() || null,
  radio: values.radio,
});

// ─── Course ─────────────────────────────────────────────────────────────────

export interface CourseFormValues {
  name: string;
  length: string;
  climb: string;
  controls: string;
  classIds: number[];
}

/** An error with the control codes it concerns, if any. */
export interface CourseFormError {
  key:
    | 'NameRequired'
    | 'NameTooLong'
    | 'NameTaken'
    | 'LengthInvalid'
    | 'ClimbInvalid'
    | 'CodesInvalid'
    | 'CodesAlternative'
    | 'CodesRepeated'
    | 'TooManyControls';
  codes?: string;
}
export type CourseFormErrors = Partial<
  Record<'name' | 'length' | 'climb' | 'controls', CourseFormError>
>;

const text = (value: number | null | undefined) =>
  value == null ? '' : String(Math.round(value));

export const courseFormValues = (row: CourseRow | null): CourseFormValues => ({
  name: row?.name ?? '',
  length: text(row?.length),
  climb: text(row?.climb),
  controls: row?.controlCodes.join(', ') ?? '',
  classIds: row?.classIds ?? [],
});

/** Codes separated by commas, spaces, lines or dashes ("31-32-33"). */
export const parseControlCodes = (value: string): string[] =>
  value.split(/[\s,;\-–—>]+/).filter(Boolean);

/** Codes of the course the event does not know yet; saving creates them. */
export function newControlCodes(
  value: string,
  controls: readonly ControlRow[]
): string[] {
  const known = new Set(controls.map(control => control.code));
  return [...new Set(parseControlCodes(value))].filter(
    code => !known.has(code) && CONTROL_CODE_PATTERN.test(code)
  );
}

const normalized = (name: string) => name.trim().toLowerCase();
const whole = (value: string) =>
  /^\d{0,6}$/.test(value.replace(/\s/g, '').trim());
const toNumber = (value: string) => {
  const digits = value.replace(/\s/g, '');
  return digits === '' ? null : Number(digits);
};

export function validateCourseForm(
  values: CourseFormValues,
  {
    otherNames,
    controls,
  }: { otherNames: readonly string[]; controls: readonly ControlRow[] }
): CourseFormErrors {
  const errors: CourseFormErrors = {};
  const name = normalized(values.name);
  if (!name) errors.name = { key: 'NameRequired' };
  else if (values.name.trim().length > COURSE_NAME_MAX_LENGTH)
    errors.name = { key: 'NameTooLong' };
  else if (otherNames.some(other => normalized(other) === name))
    errors.name = { key: 'NameTaken' };

  if (!whole(values.length) || toNumber(values.length) === 0)
    errors.length = { key: 'LengthInvalid' };
  if (!whole(values.climb) || (toNumber(values.climb) ?? 0) > 100_000)
    errors.climb = { key: 'ClimbInvalid' };

  const codes = parseControlCodes(values.controls);
  const known = new Set(controls.map(control => control.code));
  const alternatives = new Set(
    controls.flatMap(control => control.alternativeCode ?? [])
  );
  const pick = (
    key: CourseFormError['key'],
    test: (code: string, index: number) => boolean
  ) => {
    const found = [...new Set(codes.filter(test))];
    if (found.length > 0 && !errors.controls)
      errors.controls = { key, codes: found.join(', ') };
  };
  pick('CodesAlternative', code => !known.has(code) && alternatives.has(code));
  pick(
    'CodesInvalid',
    code => !known.has(code) && !CONTROL_CODE_PATTERN.test(code)
  );
  pick('CodesRepeated', (code, index) => code === codes[index - 1]);
  if (!errors.controls && codes.length > COURSE_MAX_CONTROLS)
    errors.controls = { key: 'TooManyControls' };
  return errors;
}

/** Input of `courseCreate` and `courseUpdate`; call only for valid values. */
export const courseFormInput = (values: CourseFormValues) => ({
  name: values.name.trim(),
  length: toNumber(values.length),
  climb: toNumber(values.climb),
  controlCodes: parseControlCodes(values.controls),
  classIds: values.classIds,
});
