import { describe, expect, it } from 'vitest';

import {
  bufferXmlChunks,
  el,
  escapeXmlAttribute,
  formatIofDate,
  formatIofDateTime,
  formatIofTime,
  formatXmlNumber,
  leaf,
  requiredLeaf,
  sanitizeXmlText,
  serializeXmlDocument,
} from './writer.js';

const render = (root: Parameters<typeof serializeXmlDocument>[0]) =>
  [...serializeXmlDocument(root)].join('');

describe('XML writer', () => {
  it('escapes text and attributes and drops characters XML cannot hold', () => {
    expect(sanitizeXmlText('a\u0000b\u0007c\ud800d')).toBe('abcd');
    expect(escapeXmlAttribute('"A" & <B>\n')).toBe('&quot;A&quot; &amp; &lt;B&gt;&#10;');
    expect(render(el('Name', {}, leaf('Given', 'Tom & Jerry <3>')))).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n<Name>\n  <Given>Tom &amp; Jerry &lt;3&gt;</Given>\n</Name>\n'
    );
  });

  it('omits empty optional elements and attributes, keeps required ones', () => {
    const xml = render(
      el(
        'Class',
        { sex: undefined, minAge: 21, numberOfCompetitors: null, modifyTime: '' },
        leaf('Id', ' '),
        leaf('Name', 'D21'),
        leaf('ShortName', null),
        requiredLeaf('Status', null),
        false
      )
    );
    expect(xml).toContain('<Class minAge="21" modifyTime="">');
    expect(xml).not.toContain('<Id');
    expect(xml).not.toContain('ShortName');
    expect(xml).toContain('<Status/>');
  });

  it('writes numbers in plain decimal notation', () => {
    expect(formatXmlNumber(1e-7)).toBe('0');
    expect(formatXmlNumber(1234.5)).toBe('1234.5');
    expect(formatXmlNumber(2_000_000)).toBe('2000000');
    expect(formatXmlNumber(-0)).toBe('0');
    expect(formatXmlNumber(12.3456789, 2)).toBe('12.35');
    expect(() => formatXmlNumber(Number.NaN)).toThrow(RangeError);
  });

  it('formats instants in the event time zone with its offset', () => {
    const summer = new Date('2026-05-17T08:00:00.123Z');
    expect(formatIofDateTime(summer, 'Europe/Prague')).toBe('2026-05-17T10:00:00+02:00');
    expect(formatIofDateTime(summer, 'Europe/Prague', 2)).toBe('2026-05-17T10:00:00.12+02:00');
    const winter = new Date('2026-12-31T23:30:00Z');
    expect(formatIofDateTime(winter, 'Europe/Prague')).toBe('2027-01-01T00:30:00+01:00');
    expect(formatIofDate(winter, 'Europe/Prague')).toBe('2027-01-01');
    expect(formatIofTime(winter, 'Europe/Prague')).toBe('00:30:00+01:00');
    expect(formatIofDateTime(winter, 'America/St_Johns')).toBe('2026-12-31T20:00:00-03:30');
    expect(formatIofDateTime(winter, 'UTC')).toBe('2026-12-31T23:30:00+00:00');
  });

  it('buffers small chunks into larger pieces without losing text', () => {
    const pieces = [...bufferXmlChunks(['ab', 'cd', 'ef', 'g'], 4)];
    expect(pieces).toEqual(['abcd', 'efg']);
    expect([...bufferXmlChunks([], 4)]).toEqual([]);
  });
});
