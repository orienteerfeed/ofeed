/**
 * Minimal streaming XML writer for IOF XML 3.0 exports (ADR 0023).
 *
 * Pure and runtime-independent so OFeed Edge can export offline too. The
 * caller builds a tree of `XmlNode`s in the order the IOF schema requires
 * (xsd:sequence); `null`/`undefined` children and attributes are dropped, so
 * optional elements are simply omitted when there are no data.
 */

export type XmlAttributeValue = string | number | boolean | null | undefined;

export interface XmlElement {
  name: string;
  attributes?: Readonly<Record<string, XmlAttributeValue>>;
  /** Text content; ignored when the element has children. */
  text?: string | number | null;
  children?: readonly XmlChild[];
}

export type XmlChild = XmlElement | null | undefined | false;

/** Characters XML 1.0 does not allow anywhere, even escaped. */
// eslint-disable-next-line no-control-regex
const INVALID_XML_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

/** Unpaired surrogates are not valid XML characters either. */
const LONE_SURROGATES = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

export function sanitizeXmlText(value: string): string {
  return value.replace(INVALID_XML_CHARS, '').replace(LONE_SURROGATES, '');
}

export function escapeXmlText(value: string): string {
  return sanitizeXmlText(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function escapeXmlAttribute(value: string): string {
  return escapeXmlText(value)
    .replace(/"/g, '&quot;')
    .replace(/\t/g, '&#9;')
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#13;');
}

/** Decimal notation without exponent, trailing zeros trimmed. */
export function formatXmlNumber(value: number, maxFractionDigits = 6): string {
  if (!Number.isFinite(value)) throw new RangeError(`Not a finite number: ${value}`);
  const fixed = value.toFixed(maxFractionDigits);
  const trimmed = fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed;
  return trimmed === '-0' ? '0' : trimmed;
}

function attributeText(value: Exclude<XmlAttributeValue, null | undefined>): string {
  if (typeof value === 'number') return formatXmlNumber(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return value;
}

function openTag(element: XmlElement): string {
  let tag = `<${element.name}`;
  for (const [name, value] of Object.entries(element.attributes ?? {})) {
    if (value === null || value === undefined) continue;
    tag += ` ${name}="${escapeXmlAttribute(attributeText(value))}"`;
  }
  return tag;
}

function isElement(child: XmlChild): child is XmlElement {
  return typeof child === 'object' && child !== null;
}

/**
 * Serializes an element tree as indented XML, one chunk per line, so large
 * documents can be streamed.
 */
export function* serializeXml(element: XmlElement, depth = 0): Generator<string> {
  const indent = '  '.repeat(depth);
  const children = (element.children ?? []).filter(isElement);
  if (children.length > 0) {
    yield `${indent}${openTag(element)}>\n`;
    for (const child of children) yield* serializeXml(child, depth + 1);
    yield `${indent}</${element.name}>\n`;
    return;
  }
  const text =
    element.text === null || element.text === undefined
      ? ''
      : typeof element.text === 'number'
        ? formatXmlNumber(element.text)
        : escapeXmlText(element.text);
  yield text === ''
    ? `${indent}${openTag(element)}/>\n`
    : `${indent}${openTag(element)}>${text}</${element.name}>\n`;
}

/** Whole document: declaration plus root. */
export function* serializeXmlDocument(root: XmlElement): Generator<string> {
  yield '<?xml version="1.0" encoding="UTF-8"?>\n';
  yield* serializeXml(root);
}

// ─── Builders ──────────────────────────────────────────────────────────────

/** Element with children; empty children are dropped. */
export function el(
  name: string,
  attributes: XmlElement['attributes'] = {},
  ...children: XmlChild[]
): XmlElement {
  return { name, attributes, children };
}

/**
 * Leaf element with text, or null when there is no value (so optional
 * elements disappear). Strings are trimmed; blank means no value.
 */
export function leaf(
  name: string,
  value: string | number | null | undefined,
  attributes: XmlElement['attributes'] = {}
): XmlElement | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    const trimmed = sanitizeXmlText(value).trim();
    return trimmed === '' ? null : { name, attributes, text: trimmed };
  }
  if (!Number.isFinite(value)) return null;
  return { name, attributes, text: value };
}

/** Required leaf: falls back to an empty element instead of disappearing. */
export function requiredLeaf(
  name: string,
  value: string | number | null | undefined,
  attributes: XmlElement['attributes'] = {}
): XmlElement {
  return leaf(name, value, attributes) ?? { name, attributes, text: '' };
}

// ─── Dates and times ───────────────────────────────────────────────────────

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function zonedParts(date: Date, timeZone: string): ZonedParts {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, formatter);
  }
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = Number.parseInt(part.value, 10);
  }
  return {
    year: parts.year!,
    month: parts.month!,
    day: parts.day!,
    hour: parts.hour!,
    minute: parts.minute!,
    second: parts.second!,
  };
}

const pad = (value: number, length = 2) => String(Math.abs(value)).padStart(length, '0');

/** `YYYY-MM-DD` of an instant in an IANA time zone (xsd:date). */
export function formatIofDate(date: Date, timeZone: string): string {
  const parts = zonedParts(date, timeZone);
  return `${pad(parts.year, 4)}-${pad(parts.month)}-${pad(parts.day)}`;
}

/** `HH:MM:SS±hh:mm` of an instant in an IANA time zone (xsd:time). */
export function formatIofTime(date: Date, timeZone: string): string {
  const dateTime = formatIofDateTime(date, timeZone);
  return dateTime.slice(dateTime.indexOf('T') + 1);
}

/**
 * xsd:dateTime in the event's time zone with its UTC offset, e.g.
 * `2026-05-17T10:00:00+02:00`. `fractionDigits` (0–3) keeps tenths or
 * hundredths of a second when the event times that precisely.
 */
export function formatIofDateTime(date: Date, timeZone: string, fractionDigits = 0): string {
  const time = date.getTime();
  if (!Number.isFinite(time)) throw new RangeError('Invalid date');
  const parts = zonedParts(date, timeZone);
  const wholeSecond = Math.floor(time / 1000) * 1000;
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );
  const offsetMinutes = Math.round((asUtc - wholeSecond) / 60_000);
  const sign = offsetMinutes < 0 ? '-' : '+';
  const offset = `${sign}${pad(Math.floor(Math.abs(offsetMinutes) / 60))}:${pad(Math.abs(offsetMinutes) % 60)}`;
  const digits = Math.max(0, Math.min(3, fractionDigits));
  const millis = time - wholeSecond;
  const fraction = digits > 0 ? `.${String(millis).padStart(3, '0').slice(0, digits)}` : '';
  return (
    `${pad(parts.year, 4)}-${pad(parts.month)}-${pad(parts.day)}` +
    `T${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)}${fraction}${offset}`
  );
}

/**
 * Joins small chunks into pieces of at least `minLength` characters, so a
 * stream is not flooded with one write per line.
 */
export function* bufferXmlChunks(
  source: Iterable<string>,
  minLength = 64 * 1024
): Generator<string> {
  let buffer = '';
  for (const chunk of source) {
    buffer += chunk;
    if (buffer.length >= minLength) {
      yield buffer;
      buffer = '';
    }
  }
  if (buffer !== '') yield buffer;
}
