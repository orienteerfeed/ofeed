import { CLASS_NAME_MAX_LENGTH } from '@repo/shared';

/** Class settings as shown in the settings table and the class dialog. */
export type ClassRow = {
  id: number;
  name: string;
  maxNumberOfCompetitors: number | null;
  competitorsCount: number | null;
  minAge: number | null;
  maxAge: number | null;
  minTeamMembers: number | null;
  maxTeamMembers: number | null;
  sex: string | null;
  resultListMode: string | null;
  fee: number | null;
  lateEntryFeeDisabled: boolean;
  awardedPlaces: number | null;
  startMode: string | null;
  startName: string | null;
  startWindowFrom: string | null;
  startWindowTo: string | null;
};

/** Select value for "not set", as a select item cannot have an empty value. */
export const NONE = '__none__';

export function toIntOrNull(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isNaN(parsed) ? null : parsed;
}

export function toFeeOrNull(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const parsed = Number.parseFloat(trimmed.replace(',', '.'));
  return Number.isNaN(parsed) ? null : parsed;
}

export function validateMaxCompetitors(
  value: number | null,
  competitorsCount: number | null
): 'positive' | 'belowCount' | null {
  if (value === null) return null;
  if (value < 0) return 'positive';
  if (value === 0) return null;
  if (competitorsCount !== null && value < competitorsCount)
    return 'belowCount';
  return null;
}

export interface ClassFormValues {
  name: string;
  maxCompetitors: string;
  birthYearFrom: string;
  birthYearTo: string;
  minTeamMembers: string;
  maxTeamMembers: string;
  sex: string;
  resultListMode: string;
  fee: string;
  lateEntryFeeDisabled: boolean;
  startMode: string;
  startName: string;
  awardedPlaces: string;
}

const text = (value: number | null | undefined) =>
  value == null ? '' : String(value);

/** Ages are stored, birth years are entered; the oldest year is the max age. */
export function classFormValues(
  row: ClassRow | null,
  year: number
): ClassFormValues {
  const birthYear = (age: number | null | undefined) =>
    age == null ? '' : String(year - age);
  return {
    name: row?.name ?? '',
    maxCompetitors: text(row?.maxNumberOfCompetitors),
    birthYearFrom: birthYear(row?.maxAge),
    birthYearTo: birthYear(row?.minAge),
    minTeamMembers: text(row?.minTeamMembers),
    maxTeamMembers: text(row?.maxTeamMembers),
    sex: row?.sex ?? 'B',
    resultListMode: row?.resultListMode ?? 'Default',
    fee: text(row?.fee),
    lateEntryFeeDisabled: row?.lateEntryFeeDisabled ?? false,
    startMode: row?.startMode ?? NONE,
    startName: row?.startName ?? '',
    // The database default of a class.
    awardedPlaces: row ? text(row.awardedPlaces) : '3',
  };
}

export type ClassFormError =
  | 'NameRequired'
  | 'NameTooLong'
  | 'NameTaken'
  | 'WholeNumber'
  | 'PositiveNumber'
  | 'BelowCount'
  | 'BirthYear'
  | 'BirthYearRange'
  | 'TeamRange'
  | 'Fee';

export type ClassFormErrors = Partial<
  Record<keyof ClassFormValues, ClassFormError>
>;

interface ClassFormContext {
  year: number;
  isRelay: boolean;
  competitorsCount: number | null;
  /** Saved limit; a class already above it can still be edited. */
  savedLimit: number | null;
  /** Names of the other classes of the event. */
  otherNames: string[];
}

const normalized = (name: string) => name.trim().toLowerCase();

export function validateClassForm(
  values: ClassFormValues,
  { year, isRelay, competitorsCount, savedLimit, otherNames }: ClassFormContext
): ClassFormErrors {
  const errors: ClassFormErrors = {};
  const name = normalized(values.name);
  if (!name) errors.name = 'NameRequired';
  else if (values.name.trim().length > CLASS_NAME_MAX_LENGTH)
    errors.name = 'NameTooLong';
  else if (otherNames.some(other => normalized(other) === name))
    errors.name = 'NameTaken';

  const whole = (value: string) => /^\d{0,9}$/.test(value.trim());
  if (!whole(values.maxCompetitors)) errors.maxCompetitors = 'WholeNumber';
  else if (
    toIntOrNull(values.maxCompetitors) !== savedLimit &&
    validateMaxCompetitors(
      toIntOrNull(values.maxCompetitors),
      competitorsCount
    ) === 'belowCount'
  )
    errors.maxCompetitors = 'BelowCount';

  const from = toIntOrNull(values.birthYearFrom);
  const to = toIntOrNull(values.birthYearTo);
  for (const key of ['birthYearFrom', 'birthYearTo'] as const) {
    const value = values[key].trim();
    if (value && (!/^\d{4}$/.test(value) || Number(value) < 1000))
      errors[key] = 'BirthYear';
    else if (Number(value) > year) errors[key] = 'BirthYear';
  }
  if (
    !errors.birthYearFrom &&
    !errors.birthYearTo &&
    from !== null &&
    to !== null &&
    from > to
  )
    errors.birthYearTo = 'BirthYearRange';

  const positive = (value: string) =>
    value.trim() === '' || (whole(value) && Number(value) > 0);
  if (!positive(values.awardedPlaces)) errors.awardedPlaces = 'PositiveNumber';
  if (isRelay) {
    if (!positive(values.minTeamMembers))
      errors.minTeamMembers = 'PositiveNumber';
    if (!positive(values.maxTeamMembers))
      errors.maxTeamMembers = 'PositiveNumber';
    const min = toIntOrNull(values.minTeamMembers);
    const max = toIntOrNull(values.maxTeamMembers);
    if (
      !errors.minTeamMembers &&
      !errors.maxTeamMembers &&
      min !== null &&
      max !== null &&
      min > max
    )
      errors.maxTeamMembers = 'TeamRange';
  }
  if (!/^(\d{1,8}([.,]\d{1,2})?)?$/.test(values.fee.trim())) errors.fee = 'Fee';
  return errors;
}

/** Input of `classCreate` and `classUpdate`; call only for valid values. */
export function classFormInput(
  values: ClassFormValues,
  { year, isRelay }: Pick<ClassFormContext, 'year' | 'isRelay'>
) {
  const age = (birthYear: string) => {
    const value = toIntOrNull(birthYear);
    return value === null ? null : year - value;
  };
  return {
    name: values.name.trim(),
    maxNumberOfCompetitors: toIntOrNull(values.maxCompetitors),
    minAge: age(values.birthYearTo),
    maxAge: age(values.birthYearFrom),
    ...(isRelay
      ? {
          minTeamMembers: toIntOrNull(values.minTeamMembers),
          maxTeamMembers: toIntOrNull(values.maxTeamMembers),
        }
      : {}),
    sex: values.sex,
    resultListMode: values.resultListMode,
    fee: toFeeOrNull(values.fee),
    lateEntryFeeDisabled: values.lateEntryFeeDisabled,
    startMode: values.startMode === NONE ? null : values.startMode,
    startName: values.startName.trim() || null,
    awardedPlaces: toIntOrNull(values.awardedPlaces),
  };
}
