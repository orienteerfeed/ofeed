import type { Prisma } from '../../generated/prisma/client.js';

/** Punched code → code of the control it stands for (ADR 0031). */
export type ControlAliases = ReadonlyMap<number, number>;

/** SI code of a control, or null for names such as `S1`. */
export function numericCode(code: string | null | undefined): number | null {
  if (!code || !/^\d{1,9}$/.test(code.trim())) return null;
  const value = Number(code);
  return value > 0 ? value : null;
}

/**
 * Alternative codes of an event. A code that also belongs to a real control
 * keeps its own meaning, e.g. after a course import added that control.
 */
export function buildControlAliases(
  controls: ReadonlyArray<{ code: string; alternativeCode: string | null }>,
): ControlAliases {
  const own = new Set(controls.map((control) => numericCode(control.code)));
  const aliases = new Map<number, number>();
  for (const control of controls) {
    const code = numericCode(control.code);
    const alternative = numericCode(control.alternativeCode);
    if (code !== null && alternative !== null && !own.has(alternative)) {
      aliases.set(alternative, code);
    }
  }
  return aliases;
}

export async function loadControlAliases(
  db: Pick<Prisma.TransactionClient, 'control'>,
  eventId: string,
): Promise<ControlAliases> {
  return buildControlAliases(
    await db.control.findMany({
      where: { eventId, type: 'CONTROL' },
      select: { code: true, alternativeCode: true },
    }),
  );
}

export function controlCodeOf(aliases: ControlAliases | undefined, punchedCode: number): number {
  return aliases?.get(punchedCode) ?? punchedCode;
}
