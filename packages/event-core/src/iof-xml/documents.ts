/**
 * IOF XML 3.0 document builders (ADR 0023). Every builder returns an element
 * tree whose child order follows the `xsd:sequence` of IOF.xsd; optional
 * elements appear only when the input has the data.
 */

import { competitionRanks } from '../timing/ranking.js';
import {
  IOF_XML_NAMESPACE,
  IOF_XML_VERSION,
  OFEED_XML_NAMESPACE,
  OFEED_XML_PREFIX,
  type IofCourseDataInput,
  type IofEntryListInput,
  type IofExportClass,
  type IofExportCompetitor,
  type IofExportControl,
  type IofExportCourse,
  type IofExportCourseControl,
  type IofExportEvent,
  type IofExportHeader,
  type IofExportOrganisation,
  type IofExportPerson,
  type IofExportTeam,
  type IofGeoPosition,
  type IofIdValue,
  type IofMapPosition,
  type IofResultListInput,
  type IofResultStatus,
  type IofSimpleCourse,
  type IofStartListInput,
  type OfeedAttributes,
} from './model.js';
import {
  el,
  formatIofDate,
  formatIofDateTime,
  formatIofTime,
  leaf,
  requiredLeaf,
  type XmlChild,
  type XmlElement,
} from './writer.js';

export type IofDocumentType = 'StartList' | 'ResultList' | 'CourseData' | 'EntryList';

const OFEED = (name: string) => `${OFEED_XML_PREFIX}:${name}`;
const NAMESPACE_DECLARATION = { [`xmlns:${OFEED_XML_PREFIX}`]: OFEED_XML_NAMESPACE };

function hasValues(attributes: OfeedAttributes | undefined): attributes is OfeedAttributes {
  return (
    attributes !== undefined &&
    Object.values(attributes).some(value => value !== null && value !== undefined && value !== '')
  );
}

function cleanAttributes(attributes: OfeedAttributes): OfeedAttributes {
  return Object.fromEntries(
    Object.entries(attributes).filter(([, value]) => value !== '' && value !== null)
  );
}

/** `<Extensions>` with OFeed content, or nothing when there is none. */
function extensions(...children: XmlChild[]): XmlElement | null {
  const present = children.filter((child): child is XmlElement => Boolean(child));
  return present.length > 0 ? el('Extensions', {}, ...present) : null;
}

function ofeedElement(name: string, attributes: OfeedAttributes | undefined): XmlElement | null {
  return hasValues(attributes) ? el(OFEED(name), cleanAttributes(attributes)) : null;
}

function idElement(name: string, id: IofIdValue | null | undefined): XmlElement | null {
  if (!id || id.value.trim() === '') return null;
  return leaf(name, id.value, { type: id.type ?? undefined });
}

function geoPosition(name: string, position: IofGeoPosition | null | undefined) {
  if (!position || !Number.isFinite(position.lat) || !Number.isFinite(position.lng)) return null;
  return el(name, {
    lng: position.lng,
    lat: position.lat,
    alt: Number.isFinite(position.alt) ? position.alt : undefined,
  });
}

function mapPosition(name: string, position: IofMapPosition | null | undefined) {
  if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) return null;
  return el(name, { x: position.x, y: position.y, unit: position.unit ?? undefined });
}

function finite(value: number | null | undefined): number | null {
  return value !== null && value !== undefined && Number.isFinite(value) ? value : null;
}

// ─── Shared elements ───────────────────────────────────────────────────────

function dateAndOptionalTime(name: string, date: Date | null | undefined, timeZone: string) {
  if (!date) return null;
  const time = formatIofTime(date, timeZone);
  return el(
    name,
    {},
    leaf('Date', formatIofDate(date, timeZone)),
    time.startsWith('00:00:00') ? null : leaf('Time', time)
  );
}

function country(name: string, code: string | null | undefined) {
  const normalized = code?.trim().toUpperCase();
  return normalized ? leaf(name, normalized, { code: normalized }) : null;
}

function organisation(name: string, value: IofExportOrganisation | null | undefined) {
  if (!value || value.name.trim() === '') return null;
  const address = value.address;
  const addressElement =
    address && (address.street || address.zipCode || address.city || address.country)
      ? el(
          'Address',
          {},
          leaf('Street', address.street),
          leaf('ZipCode', address.zipCode),
          leaf('City', address.city),
          country('Country', address.country)
        )
      : null;
  return el(
    name,
    {},
    idElement('Id', value.id),
    requiredLeaf('Name', value.name),
    leaf('ShortName', value.shortName),
    country('Country', value.country),
    addressElement,
    extensions(ofeedElement('Organisation', value.extension))
  );
}

function person(value: IofExportPerson) {
  return el(
    'Person',
    { sex: value.sex ?? undefined },
    ...value.ids.map(id => idElement('Id', id)),
    el('Name', {}, requiredLeaf('Family', value.family), requiredLeaf('Given', value.given)),
    country('Nationality', value.nationality)
  );
}

function simpleCourse(name: string, course: IofSimpleCourse | null | undefined) {
  if (!course) return null;
  const children = [
    idElement('Id', course.id),
    leaf('Name', course.name),
    leaf('CourseFamily', course.courseFamily),
    leaf('Length', finite(course.length)),
    leaf('Climb', finite(course.climb)),
    leaf('NumberOfControls', finite(course.numberOfControls)),
  ];
  return children.some(Boolean) ? el(name, {}, ...children) : null;
}

function controlCard(value: IofExportCompetitor) {
  if (value.card === null || value.card === undefined || String(value.card).trim() === '') {
    return null;
  }
  return leaf('ControlCard', String(value.card), {
    punchingSystem: value.punchingSystem ?? undefined,
  });
}

function bib(value: string | number | null | undefined) {
  return value === null || value === undefined ? null : leaf('BibNumber', String(value));
}

function classElement(
  value: IofExportClass,
  header: IofExportHeader,
  numberOfCompetitors: number | null
): XmlElement {
  const window = value.startWindow;
  const windowElement =
    window && (window.from || window.to)
      ? el(
          OFEED('StartWindow'),
          {},
          window.from
            ? leaf(OFEED('StartTime'), formatIofDateTime(window.from, header.timeZone))
            : null,
          window.to ? leaf(OFEED('EndTime'), formatIofDateTime(window.to, header.timeZone)) : null
        )
      : null;
  return el(
    'Class',
    {
      ...NAMESPACE_DECLARATION,
      sex: value.sex ?? undefined,
      minAge: finite(value.minAge),
      maxAge: finite(value.maxAge),
      minNumberOfTeamMembers: finite(value.minTeamMembers),
      maxNumberOfTeamMembers: finite(value.maxTeamMembers),
      numberOfCompetitors,
      maxNumberOfCompetitors: finite(value.maxNumberOfCompetitors),
      resultListMode: value.resultListMode ?? undefined,
    },
    idElement('Id', value.id),
    requiredLeaf('Name', value.name),
    ...(value.fees ?? []).map(fee =>
      el(
        'Fee',
        { type: fee.type ?? undefined },
        requiredLeaf('Name', fee.name),
        Number.isFinite(fee.amount)
          ? leaf('Amount', fee.amount, { currency: fee.currency ?? undefined })
          : null
      )
    ),
    leaf('Status', value.status),
    extensions(
      leaf(OFEED('StartMode'), value.startMode),
      windowElement,
      ofeedElement('Class', value.extension)
    )
  );
}

/** Minimal class reference (entry list). */
function classReference(value: IofExportClass): XmlElement {
  return el('Class', {}, idElement('Id', value.id), requiredLeaf('Name', value.name));
}

function eventElement(value: IofExportEvent, timeZone: string): XmlElement {
  const race = value.race;
  return el(
    'Event',
    {},
    idElement('Id', value.id),
    requiredLeaf('Name', value.name),
    dateAndOptionalTime('StartTime', value.start, timeZone),
    leaf('Form', value.form),
    organisation('Organiser', value.organiser),
    race
      ? el(
          'Race',
          {},
          requiredLeaf('RaceNumber', 1),
          requiredLeaf('Name', race.name),
          dateAndOptionalTime('StartTime', value.start, timeZone),
          geoPosition('Position', race.position),
          leaf('Discipline', race.discipline)
        )
      : null,
    ...(value.urls ?? []).map(url => leaf('URL', url.url, { type: url.type })),
    extensions(ofeedElement('Event', value.extension))
  );
}

function root(
  name: IofDocumentType,
  header: IofExportHeader,
  attributes: Record<string, string | undefined>,
  ...children: XmlChild[]
): XmlElement {
  return el(
    name,
    {
      xmlns: IOF_XML_NAMESPACE,
      ...NAMESPACE_DECLARATION,
      iofVersion: IOF_XML_VERSION,
      createTime: formatIofDateTime(header.createTime, header.timeZone),
      creator: header.creator,
      ...attributes,
    },
    eventElement(header.event, header.timeZone),
    ...children
  );
}

function instant(header: IofExportHeader, date: Date | null | undefined) {
  return date ? formatIofDateTime(date, header.timeZone, header.timeFractionDigits ?? 0) : null;
}

function competitorExtensions(value: IofExportCompetitor) {
  return extensions(ofeedElement('Competitor', value.extension));
}

// ─── Ordering and ranking ──────────────────────────────────────────────────

/** Display order of competitors without a place (IOF spelling). */
const UNRANKED_STATUS_ORDER: readonly IofResultStatus[] = [
  'OK',
  'Finished',
  'NotCompeting',
  'OverTime',
  'MissingPunch',
  'Disqualified',
  'DidNotFinish',
  'SportingWithdrawal',
  'Active',
  'Moved',
  'MovedUp',
  'DidNotStart',
  'Inactive',
  'DidNotEnter',
  'Cancelled',
];

const byName = (a: IofExportCompetitor, b: IofExportCompetitor) =>
  a.person.family.localeCompare(b.person.family) ||
  a.person.given.localeCompare(b.person.given) ||
  a.key.localeCompare(b.key);

function isRankable(value: IofExportCompetitor): boolean {
  return value.status === 'OK' && finite(value.timeSeconds) !== null;
}

export interface IofRankedCompetitor {
  readonly competitor: IofExportCompetitor;
  readonly position: number | null;
  readonly timeBehindSeconds: number | null;
}

/**
 * Places and time behind for one class: only `OK` with a time is ranked, ties
 * share a place (1, 2, 2, 4); the rest follow by status, then name.
 */
export function rankIofClass(competitors: readonly IofExportCompetitor[]): IofRankedCompetitor[] {
  const ranked = competitors
    .filter(isRankable)
    .sort((a, b) => (a.timeSeconds ?? 0) - (b.timeSeconds ?? 0) || byName(a, b));
  const positions = competitionRanks(
    ranked.map(value => value.timeSeconds ?? 0),
    true
  );
  const winner = ranked[0]?.timeSeconds ?? 0;
  const unranked = competitors
    .filter(value => !isRankable(value))
    .sort(
      (a, b) =>
        UNRANKED_STATUS_ORDER.indexOf(a.status) - UNRANKED_STATUS_ORDER.indexOf(b.status) ||
        byName(a, b)
    );
  return [
    ...ranked.map((competitor, index) => ({
      competitor,
      position: positions[index] ?? null,
      timeBehindSeconds: (competitor.timeSeconds ?? 0) - winner,
    })),
    ...unranked.map(competitor => ({ competitor, position: null, timeBehindSeconds: null })),
  ];
}

function byStartTime(a: IofExportCompetitor, b: IofExportCompetitor) {
  const at = a.startTime?.getTime() ?? Number.POSITIVE_INFINITY;
  const bt = b.startTime?.getTime() ?? Number.POSITIVE_INFINITY;
  if (at !== bt) return at < bt ? -1 : 1;
  const ab = Number(a.bibNumber ?? Number.POSITIVE_INFINITY);
  const bb = Number(b.bibNumber ?? Number.POSITIVE_INFINITY);
  return (Number.isNaN(ab) || Number.isNaN(bb) ? 0 : ab - bb) || byName(a, b);
}

function teamOrder(a: IofExportTeam, b: IofExportTeam) {
  return Number(a.bibNumber ?? 0) - Number(b.bibNumber ?? 0) || a.name.localeCompare(b.name);
}

function byLeg(a: IofExportCompetitor, b: IofExportCompetitor) {
  return (a.team?.leg ?? Number.MAX_SAFE_INTEGER) - (b.team?.leg ?? Number.MAX_SAFE_INTEGER);
}

interface ClassGroup {
  readonly value: IofExportClass;
  readonly individuals: IofExportCompetitor[];
  readonly teams: { team: IofExportTeam; members: IofExportCompetitor[] }[];
}

function groupByClass(
  classes: readonly IofExportClass[],
  competitors: readonly IofExportCompetitor[],
  teams: readonly IofExportTeam[]
): ClassGroup[] {
  const groups = new Map<string, ClassGroup>(
    classes.map(value => [value.key, { value, individuals: [], teams: [] }])
  );
  const teamGroups = new Map<string, { team: IofExportTeam; members: IofExportCompetitor[] }>();
  for (const team of [...teams].sort(teamOrder)) {
    const group = groups.get(team.classKey);
    if (!group) continue;
    const entry = { team, members: [] as IofExportCompetitor[] };
    group.teams.push(entry);
    teamGroups.set(team.key, entry);
  }
  for (const competitor of competitors) {
    const team = competitor.team ? teamGroups.get(competitor.team.key) : undefined;
    if (team) team.members.push(competitor);
    else groups.get(competitor.classKey)?.individuals.push(competitor);
  }
  for (const group of groups.values()) {
    for (const team of group.teams) team.members.sort(byLeg);
  }
  return [...groups.values()];
}

function classCourses(value: IofExportClass) {
  return (value.courses ?? []).map(course => simpleCourse('Course', course));
}

function classSize(group: ClassGroup) {
  return group.individuals.length + group.teams.reduce((sum, team) => sum + team.members.length, 0);
}

// ─── StartList ─────────────────────────────────────────────────────────────

function personRaceStart(name: string, header: IofExportHeader, value: IofExportCompetitor) {
  return el(
    name,
    {},
    value.team ? leaf('Leg', finite(value.team.leg)) : null,
    bib(value.bibNumber),
    leaf('StartTime', instant(header, value.startTime)),
    controlCard(value)
  );
}

export function buildIofStartList(input: IofStartListInput): XmlElement {
  const groups = groupByClass(input.classes, input.competitors, input.teams ?? []);
  return root(
    'StartList',
    input,
    {},
    ...groups.map(group =>
      el(
        'ClassStart',
        {},
        classElement(group.value, input, classSize(group)),
        ...classCourses(group.value),
        leaf('StartName', group.value.startName),
        ...[...group.individuals]
          .sort(byStartTime)
          .map(competitor =>
            el(
              'PersonStart',
              {},
              idElement('EntryId', competitor.entryId),
              person(competitor.person),
              organisation('Organisation', competitor.organisation),
              personRaceStart('Start', input, { ...competitor, team: null }),
              competitorExtensions(competitor)
            )
          ),
        ...group.teams.map(({ team, members }) =>
          el(
            'TeamStart',
            {},
            idElement('EntryId', team.entryId),
            leaf('Name', team.name),
            organisation('Organisation', team.organisation),
            bib(team.bibNumber),
            ...members.map(member =>
              el(
                'TeamMemberStart',
                {},
                idElement('EntryId', member.entryId),
                person(member.person),
                organisation('Organisation', member.organisation),
                personRaceStart('Start', input, member),
                competitorExtensions(member)
              )
            ),
            extensions(ofeedElement('Team', team.extension))
          )
        )
      )
    )
  );
}

// ─── ResultList ────────────────────────────────────────────────────────────

function splitTimes(value: IofExportCompetitor) {
  return (value.splits ?? []).map(split =>
    el(
      'SplitTime',
      { status: split.timeSeconds === null ? 'Missing' : undefined },
      requiredLeaf('ControlCode', split.controlCode),
      leaf('Time', finite(split.timeSeconds))
    )
  );
}

function raceResult(
  header: IofExportHeader,
  value: IofExportCompetitor,
  ranking: { position: number | null; timeBehindSeconds: number | null } | null,
  showTimes: boolean
) {
  const leg = value.team ? finite(value.team.leg) : null;
  return el(
    'Result',
    {},
    value.team ? leaf('Leg', leg) : null,
    bib(value.bibNumber),
    leaf('StartTime', instant(header, value.startTime)),
    showTimes ? leaf('FinishTime', instant(header, value.finishTime)) : null,
    showTimes ? leaf('Time', finite(value.timeSeconds)) : null,
    ranking && !value.team ? leaf('TimeBehind', ranking.timeBehindSeconds) : null,
    ranking && !value.team ? leaf('Position', ranking.position) : null,
    requiredLeaf('Status', value.status),
    ...(showTimes ? splitTimes(value) : []),
    controlCard(value)
  );
}

export function buildIofResultList(input: IofResultListInput): XmlElement {
  const groups = groupByClass(input.classes, input.competitors, input.teams ?? []);
  return root(
    'ResultList',
    input,
    {},
    ...groups.map(group => {
      const mode = group.value.resultListMode ?? 'Default';
      const ordered = mode === 'Default';
      const showTimes = mode !== 'UnorderedNoTimes';
      const ranked = ordered
        ? rankIofClass(group.individuals)
        : [...group.individuals]
            .sort(byName)
            .map(competitor => ({ competitor, position: null, timeBehindSeconds: null }));
      return el(
        'ClassResult',
        {},
        classElement(group.value, input, classSize(group)),
        ...classCourses(group.value),
        ...ranked.map(({ competitor, position, timeBehindSeconds }) =>
          el(
            'PersonResult',
            {},
            idElement('EntryId', competitor.entryId),
            person(competitor.person),
            organisation('Organisation', competitor.organisation),
            raceResult(
              input,
              { ...competitor, team: null },
              ordered ? { position, timeBehindSeconds } : null,
              showTimes
            ),
            competitorExtensions(competitor)
          )
        ),
        ...group.teams.map(({ team, members }) =>
          el(
            'TeamResult',
            {},
            idElement('EntryId', team.entryId),
            requiredLeaf('Name', team.name),
            organisation('Organisation', team.organisation),
            bib(team.bibNumber),
            ...members.map(member =>
              el(
                'TeamMemberResult',
                {},
                idElement('EntryId', member.entryId),
                person(member.person),
                organisation('Organisation', member.organisation),
                raceResult(input, member, null, showTimes),
                competitorExtensions(member)
              )
            ),
            extensions(ofeedElement('Team', team.extension))
          )
        )
      );
    })
  );
}

// ─── EntryList ─────────────────────────────────────────────────────────────

export function buildIofEntryList(input: IofEntryListInput): XmlElement {
  const classes = new Map(input.classes.map(value => [value.key, value]));
  const competitors = [...input.competitors].sort(
    (a, b) =>
      (classes.get(a.classKey)?.name ?? '').localeCompare(classes.get(b.classKey)?.name ?? '') ||
      byName(a, b)
  );
  return root(
    'EntryList',
    input,
    {},
    ...competitors.map(competitor => {
      const classValue = classes.get(competitor.classKey);
      return el(
        'PersonEntry',
        {},
        idElement('Id', competitor.entryId),
        person(competitor.person),
        organisation('Organisation', competitor.organisation),
        controlCard(competitor),
        classValue ? classReference(classValue) : null,
        leaf('EntryTime', instant(input, competitor.entryTime)),
        competitorExtensions(competitor)
      );
    })
  );
}

// ─── CourseData ────────────────────────────────────────────────────────────

function controlElement(value: IofExportControl) {
  return el(
    'Control',
    { type: value.type && value.type !== 'Control' ? value.type : undefined },
    requiredLeaf('Id', value.code),
    leaf('Name', value.name),
    geoPosition('Position', value.position),
    mapPosition('MapPosition', value.mapPosition),
    extensions(ofeedElement('Control', value.extension))
  );
}

function courseControlElement(value: IofExportCourseControl) {
  return el(
    'CourseControl',
    {
      type: value.type ?? undefined,
      randomOrder: value.randomOrder ? true : undefined,
      specialInstruction:
        value.specialInstruction && value.specialInstruction !== 'None'
          ? value.specialInstruction
          : undefined,
      tapedRouteLength: finite(value.tapedRouteLength),
    },
    requiredLeaf('Control', value.controlCode),
    leaf('MapText', value.mapText),
    mapPosition('MapTextPosition', value.mapTextPosition),
    leaf('LegLength', finite(value.legLength)),
    leaf('Score', finite(value.score))
  );
}

/** IOF requires at least two course controls (start and finish included). */
export function isExportableCourse(course: IofExportCourse): boolean {
  return course.controls.length >= 2;
}

function courseElement(value: IofExportCourse) {
  return el(
    'Course',
    { numberOfCompetitors: finite(value.numberOfCompetitors) },
    idElement('Id', value.id),
    requiredLeaf('Name', value.name),
    leaf('CourseFamily', value.courseFamily),
    leaf('Length', finite(value.length)),
    leaf('Climb', finite(value.climb)),
    ...value.controls.map(courseControlElement),
    leaf('MapId', finite(value.mapId)),
    extensions(ofeedElement('Course', value.extension))
  );
}

export function buildIofCourseData(input: IofCourseDataInput): XmlElement {
  return root(
    'CourseData',
    input,
    {},
    el(
      'RaceCourseData',
      {},
      ...input.maps
        .filter(map => Number.isFinite(map.scale) && map.scale > 0)
        .map(map =>
          el(
            'Map',
            {},
            leaf('Id', map.id),
            requiredLeaf('Scale', map.scale),
            mapPosition('MapPositionTopLeft', map.topLeft),
            mapPosition('MapPositionBottomRight', map.bottomRight),
            extensions(ofeedElement('Map', map.extension))
          )
        ),
      ...input.controls.map(controlElement),
      ...input.courses.filter(isExportableCourse).map(courseElement),
      ...input.classAssignments.map(assignment =>
        el(
          'ClassCourseAssignment',
          { numberOfCompetitors: finite(assignment.numberOfCompetitors) },
          idElement('ClassId', assignment.classId),
          requiredLeaf('ClassName', assignment.className),
          leaf('CourseName', assignment.courseName),
          leaf('CourseFamily', assignment.courseFamily)
        )
      )
    )
  );
}
