import { FEEDBACK_LIMITS, feedbackSubmissionSchema } from '@repo/shared';

export type ValidatedField = 'title' | 'message' | 'email' | 'consent';
export type FieldErrorKey =
  'Required' | 'TooShort' | 'TooLong' | 'InvalidEmail' | 'ConsentRequired';

/**
 * Validates one form field against `feedbackSubmissionSchema` (the source of
 * truth shared with the server) and maps the failure to a translation key.
 */
export function validateFeedbackField(
  field: ValidatedField,
  value: unknown
): FieldErrorKey | undefined {
  if (field === 'consent') {
    return value === true ? undefined : 'ConsentRequired';
  }
  const text = typeof value === 'string' ? value.trim() : '';
  if (text === '') return 'Required';
  const result = feedbackSubmissionSchema.shape[field].safeParse(value);
  if (result.success) return undefined;
  const code = result.error.issues[0]?.code;
  if (code === 'too_small') return 'TooShort';
  if (code === 'too_big') return 'TooLong';
  return field === 'email' ? 'InvalidEmail' : 'Required';
}

export function fieldErrorParams(field: ValidatedField): {
  min?: number;
  max?: number;
} {
  switch (field) {
    case 'title':
      return { min: FEEDBACK_LIMITS.titleMin, max: FEEDBACK_LIMITS.titleMax };
    case 'message':
      return {
        min: FEEDBACK_LIMITS.messageMin,
        max: FEEDBACK_LIMITS.messageMax,
      };
    case 'email':
      return { max: FEEDBACK_LIMITS.emailMax };
    default:
      return {};
  }
}
