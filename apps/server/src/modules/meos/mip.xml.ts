import type { ResultStatus } from '../../generated/prisma/enums.js';
import { MEOS_MIP_NAMESPACE } from './meos.protocol.js';

export type MipEntry = {
  id: number;
  localId?: number;
  extId?: string;
  classId?: number;
  className?: string;
  /** Local time of day, `HH:MM:SS`. */
  startTime?: string;
  firstname: string;
  lastname: string;
  nationality?: string | null;
  club?: string | null;
  card?: number | null;
  bibNumber?: number | null;
  rank?: number | null;
  note?: string | null;
  status?: ResultStatus;
};

export type MipPunch = {
  code: number;
  time: number;
  card?: number;
  startNumber?: number;
  /** MeOS overrides `code` with the special punch when `type` is present. */
  type?: 'start' | 'finish' | 'check';
};

export type MipDocument = {
  firstId?: number;
  lastId: number;
  entries: MipEntry[];
  punches?: MipPunch[];
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function attr(name: string, value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  return ` ${name}="${escapeXml(String(value))}"`;
}

function element(name: string, value: string | number | null | undefined, attrs = ''): string {
  if (value === null || value === undefined || value === '') return '';
  return `<${name}${attrs}>${escapeXml(String(value))}</${name}>`;
}

export function mapResultStatusToMipStatus(status: ResultStatus | undefined): string | undefined {
  switch (status) {
    case 'OK':
    case 'Finished':
      return 'OK';
    case 'MissingPunch':
      return 'MP';
    case 'Disqualified':
      return 'DQ';
    case 'DidNotFinish':
      return 'NF';
    case 'DidNotStart':
      return 'NS';
    case 'OverTime':
      return 'MX';
    case 'NotCompeting':
      return 'NC';
    case 'Cancelled':
      return 'CC';
    case 'Inactive':
      return 'UN';
    default:
      return undefined;
  }
}

function formatEntryName(entry: MipEntry): string {
  const lastname = entry.lastname.trim();
  const firstname = entry.firstname.trim();
  if (lastname && firstname) return `${lastname}, ${firstname}`;
  return lastname || firstname;
}

function renderEntry(entry: MipEntry): string {
  const mipStatus = mapResultStatusToMipStatus(entry.status);
  const attributes =
    attr('localId', entry.localId) +
    (entry.localId === undefined ? attr('id', entry.id) : '') +
    attr('extId', entry.extId) +
    attr('classid', entry.classId) +
    (entry.classId === undefined ? attr('classname', entry.className) : '');

  const body =
    element('name', formatEntryName(entry), attr('nationality', entry.nationality)) +
    element('status', mipStatus) +
    element('club', entry.club) +
    element('card', entry.card) +
    element('bib', entry.bibNumber) +
    element('rank', entry.rank) +
    element('starttime', entry.startTime) +
    // An empty element clears the note in MeOS; a missing one keeps it.
    (entry.note === '' ? '<text></text>' : element('text', entry.note));

  return `<entry${attributes}>${body}</entry>`;
}

function renderPunch(punch: MipPunch): string {
  const identity =
    punch.card !== undefined ? attr('card', punch.card) : attr('sno', punch.startNumber);

  return `<p${attr('code', punch.code)}${identity}${attr('time', punch.time)}${attr('type', punch.type)}/>`;
}

export function renderMipDocument(document: MipDocument): string {
  const firstIdAttribute = document.firstId !== undefined ? attr('firstid', document.firstId) : '';
  const entries = document.entries.map(renderEntry).join('');
  const punches = (document.punches ?? []).map(renderPunch).join('');

  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    `<MIPData xmlns="${MEOS_MIP_NAMESPACE}"${firstIdAttribute}${attr('lastid', document.lastId)}>` +
    entries +
    punches +
    '</MIPData>'
  );
}
