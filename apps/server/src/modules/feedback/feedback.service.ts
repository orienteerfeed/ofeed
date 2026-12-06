import { FEEDBACK_LIMITS, feedbackSubmissionSchema } from '@repo/shared';
import type { FeedbackSubmission } from '@repo/shared';

import { toValidationIssues, type ValidationIssue } from '../../lib/validation/zod.js';

import { sanitizeAttachmentFilename, sniffAttachmentType } from './feedback.sniff.js';
import type { DiscordAttachment } from './feedback.discord.js';

/** Multipart field names. `cf-turnstile-response` is the widget's default field name. */
export const TURNSTILE_FIELDS = ['turnstileToken', 'cf-turnstile-response'] as const;

export function readTurnstileToken(form: FormData): string {
  for (const name of TURNSTILE_FIELDS) {
    const value = form.get(name);
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return '';
}

export type ParsedSubmission =
  | { ok: true; submission: FeedbackSubmission }
  | { ok: false; errors: ValidationIssue[] };

function textField(form: FormData, name: string): string | undefined {
  const value = form.get(name);
  return typeof value === 'string' ? value : undefined;
}

/** Validates text fields with the shared schema (client and server use the same contract). */
export function parseSubmissionFields(form: FormData): ParsedSubmission {
  const errors: ValidationIssue[] = [];
  let technicalData: unknown;
  const rawTechnical = textField(form, 'technicalData');
  if (rawTechnical !== undefined && rawTechnical.trim() !== '') {
    try {
      technicalData = JSON.parse(rawTechnical);
    } catch {
      errors.push({ msg: 'Must be valid JSON', param: 'technicalData', location: 'all' });
    }
  }
  if (errors.length > 0) return { ok: false, errors };

  const result = feedbackSubmissionSchema.safeParse({
    type: textField(form, 'type'),
    title: textField(form, 'title'),
    message: textField(form, 'message'),
    email: textField(form, 'email'),
    consent: textField(form, 'consent') === 'true',
    technicalData,
  });
  if (!result.success) return { ok: false, errors: toValidationIssues(result.error) };
  return { ok: true, submission: result.data };
}

export type AttachmentCheck =
  | { ok: true; attachments: DiscordAttachment[] }
  | { ok: false; status: 413 | 415; message: string };

/** Collects `files` parts, ignoring the empty part browsers send when nothing was selected. */
export function collectFiles(form: FormData): File[] | null {
  const files: File[] = [];
  for (const value of form.getAll('files')) {
    if (typeof value === 'string') {
      // Some parsers deliver the empty "no file selected" part as an empty string.
      if (value === '') continue;
      return null;
    }
    if (value.size === 0 && value.name === '') continue;
    files.push(value);
  }
  return files;
}

/** Size/count limits first, then magic-byte sniffing. Nothing is sent unless every file passes. */
export async function checkAttachments(files: readonly File[]): Promise<AttachmentCheck> {
  if (files.length > FEEDBACK_LIMITS.maxFiles) {
    return { ok: false, status: 413, message: `At most ${FEEDBACK_LIMITS.maxFiles} files` };
  }
  let total = 0;
  for (const file of files) {
    if (file.size > FEEDBACK_LIMITS.maxFileBytes) {
      return { ok: false, status: 413, message: 'A file exceeds the size limit' };
    }
    total += file.size;
  }
  if (total > FEEDBACK_LIMITS.maxTotalBytes) {
    return { ok: false, status: 413, message: 'Attachments exceed the total size limit' };
  }

  const attachments: DiscordAttachment[] = [];
  for (const [index, file] of files.entries()) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = sniffAttachmentType(bytes);
    if (type === null) {
      return {
        ok: false,
        status: 415,
        message: `File ${index + 1} has a disallowed type`,
      };
    }
    attachments.push({
      filename: sanitizeAttachmentFilename(file.name, type, index),
      contentType: type,
      bytes,
    });
  }
  return { ok: true, attachments };
}
