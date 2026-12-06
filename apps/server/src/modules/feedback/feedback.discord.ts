import type { FeedbackSubmission, FeedbackType } from '@repo/shared';

// Limits from https://discord.com/developers/docs/resources/message and
// https://discord.com/developers/docs/resources/webhook (re-check when they change).
export const DISCORD_LIMITS = {
  embedTitle: 256,
  embedDescription: 4096,
  fieldName: 256,
  fieldValue: 1024,
  fields: 25,
  embedTotal: 6000,
} as const;

export const FEEDBACK_USER_AGENT = 'OFeedFeedback (https://ofeed.live)';
const DISCORD_TIMEOUT_MS = 30_000;
const TRUNCATED = ' (truncated)';

const COLOR_BY_TYPE: Record<FeedbackType, number> = {
  bug: 0xe5484d,
  feature: 0x3e63dd,
  contact: 0x30a46c,
};

const LABEL_BY_TYPE: Record<FeedbackType, string> = {
  bug: 'Bug report',
  feature: 'Feature request',
  contact: 'Contact',
};

export type DiscordAttachment = { filename: string; contentType: string; bytes: Uint8Array };

type EmbedField = { name: string; value: string; inline?: boolean };
type Embed = {
  title: string;
  description: string;
  color: number;
  fields: EmbedField[];
  timestamp: string;
};

export function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, Math.max(0, max - TRUNCATED.length))}${TRUNCATED}`;
}

function embedLength(embed: Embed): number {
  return (
    embed.title.length +
    embed.description.length +
    embed.fields.reduce((sum, f) => sum + f.name.length + f.value.length, 0)
  );
}

function technicalDataLines(data: NonNullable<FeedbackSubmission['technicalData']>): string {
  const lines: string[] = [];
  if (data.userAgent) lines.push(`userAgent: ${data.userAgent}`);
  if (data.locale) lines.push(`locale: ${data.locale}`);
  if (data.viewport) lines.push(`viewport: ${data.viewport.width}x${data.viewport.height}`);
  if (data.theme) lines.push(`theme: ${data.theme}`);
  // Neutralise code fences so user text cannot break out of the block.
  return lines.join('\n').replaceAll('```', "'''");
}

/** Builds the webhook JSON. User text only appears inside the embed, never in `content`. */
export function buildDiscordPayload(
  submission: FeedbackSubmission,
  attachments: readonly Pick<DiscordAttachment, 'filename'>[],
  now: Date = new Date(),
) {
  const fields: EmbedField[] = [
    { name: 'E-mail', value: truncate(submission.email, DISCORD_LIMITS.fieldValue), inline: true },
  ];
  const technical = submission.technicalData;
  if (technical?.route) {
    fields.push({
      name: 'Route',
      value: truncate(technical.route, DISCORD_LIMITS.fieldValue),
      inline: true,
    });
  }
  if (technical?.appVersion) {
    fields.push({
      name: 'App version',
      value: truncate(technical.appVersion, DISCORD_LIMITS.fieldValue),
      inline: true,
    });
  }
  if (technical) {
    const lines = technicalDataLines(technical);
    if (lines.length > 0) {
      fields.push({
        name: 'Technical data',
        value: `\`\`\`\n${truncate(lines, DISCORD_LIMITS.fieldValue - 8)}\n\`\`\``,
      });
    }
  }
  fields.push({ name: 'Attachments', value: String(attachments.length), inline: true });

  const embed: Embed = {
    title: truncate(
      `[${LABEL_BY_TYPE[submission.type]}] ${submission.title}`,
      DISCORD_LIMITS.embedTitle,
    ),
    description: truncate(submission.message, DISCORD_LIMITS.embedDescription),
    color: COLOR_BY_TYPE[submission.type],
    fields: fields.slice(0, DISCORD_LIMITS.fields),
    timestamp: now.toISOString(),
  };

  const overflow = embedLength(embed) - DISCORD_LIMITS.embedTotal;
  if (overflow > 0) {
    embed.description = truncate(
      embed.description,
      Math.max(0, embed.description.length - overflow),
    );
  }

  return {
    allowed_mentions: { parse: [] as string[] },
    embeds: [embed],
    attachments: attachments.map((a, id) => ({ id, filename: a.filename })),
  };
}

export type DiscordDeliveryResult =
  | { ok: true }
  | { ok: false; reason: 'rejected' | 'unavailable'; status: number | null };

/** The webhook URL and body text never leave this function (not logged, not returned). */
export async function deliverToDiscord(input: {
  webhookUrl: string;
  submission: FeedbackSubmission;
  attachments: readonly DiscordAttachment[];
  fetchImpl?: typeof fetch;
}): Promise<DiscordDeliveryResult> {
  const { webhookUrl, submission, attachments, fetchImpl = fetch } = input;
  const form = new FormData();
  form.append('payload_json', JSON.stringify(buildDiscordPayload(submission, attachments)));
  attachments.forEach((file, index) => {
    form.append(
      `files[${index}]`,
      new Blob([file.bytes as BlobPart], { type: file.contentType }),
      file.filename,
    );
  });

  let response: Response;
  try {
    response = await fetchImpl(webhookUrl, {
      method: 'POST',
      headers: { 'user-agent': FEEDBACK_USER_AGENT },
      body: form,
      signal: AbortSignal.timeout(DISCORD_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, reason: 'unavailable', status: null };
  }
  if (response.ok) return { ok: true };
  return { ok: false, reason: 'rejected', status: response.status };
}
