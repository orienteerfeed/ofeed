import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..', '..', 'src');
const NATIVE_TYPE =
  /type\s*=\s*(?:\{\s*)?['"](date|time|datetime-local|month)['"]/;
// Form wrappers map these `type` values onto the app pickers.
const PICKER_WRAPPERS = new Set(['Field', 'ReactiveField', 'InputWithHelper']);

/** True when a forbidden `type` sits on an element that renders a native control. */
function hasNativeDateInput(source: string): boolean {
  const global = new RegExp(NATIVE_TYPE.source, 'g');
  for (const match of source.matchAll(global)) {
    const tagStart = source.lastIndexOf('<', match.index);
    const tag = /^<([A-Za-z][\w.]*)/.exec(source.slice(tagStart))?.[1];
    if (!tag || !PICKER_WRAPPERS.has(tag)) return true;
  }
  return false;
}
// The pickers themselves may reference the names (they render no native type).
const ALLOWED = new Set(
  [
    ['components', 'atoms', 'TimePickerInput.tsx'],
    ['components', 'atoms', 'PickerTrigger.tsx'],
    ['components', 'molecules', 'DatePicker.tsx'],
    ['components', 'molecules', 'DateTimePicker.tsx'],
    ['components', 'molecules', 'MonthPicker.tsx'],
    // Maps the legacy `type` prop onto the pickers.
    ['components', 'molecules', 'InputWithHelper.tsx'],
  ].map(parts => parts.join(sep))
);

function collect(dir: string): string[] {
  return readdirSync(dir).flatMap(entry => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return collect(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}

describe('native date and time inputs', () => {
  it('never appear in src/**/*.tsx', () => {
    const offenders = collect(SRC)
      .filter(file => !ALLOWED.has(relative(SRC, file)))
      .filter(file => hasNativeDateInput(readFileSync(file, 'utf8')))
      .map(file => relative(SRC, file));
    expect(offenders).toEqual([]);
  });

  it('detects the forbidden patterns', () => {
    expect(NATIVE_TYPE.test('<Input type="date" />')).toBe(true);
    expect(NATIVE_TYPE.test("<input type={'time'} />")).toBe(true);
    expect(NATIVE_TYPE.test('<Input type="datetime-local" />')).toBe(true);
    expect(NATIVE_TYPE.test('<Input type="month" />')).toBe(true);
    expect(NATIVE_TYPE.test('<Input type="text" />')).toBe(false);
    expect(hasNativeDateInput('<Input\n  id="a"\n  type="date"\n/>')).toBe(
      true
    );
    expect(hasNativeDateInput('<ReactiveField name="d" type="date" />')).toBe(
      false
    );
  });
});
