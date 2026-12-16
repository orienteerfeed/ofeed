/**
 * Plain input for the IOF XML 3.0 export (ADR 0023). The server loader fills
 * these from Prisma; OFeed Edge can fill them from its local store. Values
 * already use IOF spelling, so the document builders stay mechanical.
 */

import type { XmlAttributeValue } from './writer.js';

export const IOF_XML_NAMESPACE = 'http://www.orienteering.org/datastandard/3.0';
export const OFEED_XML_NAMESPACE = 'https://ofeed.live/xml/extensions/1';
export const OFEED_XML_PREFIX = 'ofeed';
export const IOF_XML_VERSION = '3.0';

export const IOF_RESULT_STATUSES = [
  'OK',
  'Finished',
  'MissingPunch',
  'Disqualified',
  'DidNotFinish',
  'Active',
  'Inactive',
  'OverTime',
  'SportingWithdrawal',
  'NotCompeting',
  'Moved',
  'MovedUp',
  'DidNotStart',
  'DidNotEnter',
  'Cancelled',
] as const;
export type IofResultStatus = (typeof IOF_RESULT_STATUSES)[number];

export type IofEventForm = 'Individual' | 'Team' | 'Relay';
export type IofRaceDiscipline = 'Sprint' | 'Middle' | 'Long' | 'Ultralong' | 'Other';
export type IofClassStatus = 'Normal' | 'Divided' | 'Joined' | 'Invalidated' | 'InvalidatedNoFee';
export type IofResultListMode = 'Default' | 'Unordered' | 'UnorderedNoTimes';
export type IofSex = 'B' | 'F' | 'M';
export type IofControlType = 'Control' | 'Start' | 'Finish' | 'CrossingPoint' | 'EndOfMarkedRoute';
export type IofMapUnit = 'mm' | 'px';
export type IofSpecialInstruction =
  | 'None'
  | 'TapedRoute'
  | 'FunnelTapedRoute'
  | 'MandatoryCrossingPoint'
  | 'MandatoryOutOfBoundsAreaPassage';

/** OFeed data without an IOF element: attributes of an `ofeed:*` element in `Extensions`. */
export type OfeedAttributes = Readonly<Record<string, XmlAttributeValue>>;

export interface IofIdValue {
  readonly value: string;
  readonly type?: string | null;
}

export interface IofGeoPosition {
  readonly lat: number;
  readonly lng: number;
  readonly alt?: number | null;
}

export interface IofMapPosition {
  readonly x: number;
  readonly y: number;
  readonly unit?: IofMapUnit | null;
}

export interface IofAddress {
  readonly street?: string | null;
  readonly zipCode?: string | null;
  readonly city?: string | null;
  /** ISO 3166-1 alpha-3. */
  readonly country?: string | null;
}

export interface IofExportOrganisation {
  readonly id?: IofIdValue | null;
  readonly name: string;
  readonly shortName?: string | null;
  /** ISO 3166-1 alpha-3 (IOF country code). */
  readonly country?: string | null;
  readonly address?: IofAddress | null;
  readonly extension?: OfeedAttributes;
}

export interface IofSimpleCourse {
  readonly id?: IofIdValue | null;
  readonly name?: string | null;
  readonly courseFamily?: string | null;
  /** Metres. */
  readonly length?: number | null;
  /** Metres. */
  readonly climb?: number | null;
  readonly numberOfControls?: number | null;
}

export interface IofExportEvent {
  readonly id?: IofIdValue | null;
  readonly name: string;
  /** Event start; the local time is written only when it is not midnight. */
  readonly start?: Date | null;
  readonly form?: IofEventForm | null;
  readonly organiser?: IofExportOrganisation | null;
  readonly race?: {
    readonly name: string;
    readonly position?: IofGeoPosition | null;
    readonly discipline?: IofRaceDiscipline | null;
  } | null;
  readonly urls?: readonly {
    readonly url: string;
    readonly type: 'Website' | 'StartList' | 'ResultList' | 'Other';
  }[];
  readonly extension?: OfeedAttributes;
}

export interface IofExportFee {
  readonly name: string;
  readonly amount: number;
  /** ISO 4217. */
  readonly currency?: string | null;
  readonly type?: 'Normal' | 'Late';
}

export interface IofExportClass {
  /** OFeed key that competitors and teams refer to. */
  readonly key: string;
  readonly id?: IofIdValue | null;
  readonly name: string;
  readonly sex?: IofSex | null;
  readonly minAge?: number | null;
  readonly maxAge?: number | null;
  readonly minTeamMembers?: number | null;
  readonly maxTeamMembers?: number | null;
  readonly maxNumberOfCompetitors?: number | null;
  readonly resultListMode?: IofResultListMode | null;
  readonly status?: IofClassStatus | null;
  readonly fees?: readonly IofExportFee[];
  /** Courses of the class: the main one first, then variants. */
  readonly courses?: readonly IofSimpleCourse[];
  readonly startName?: string | null;
  /** Written as `ofeed:StartMode`, which the OFeed importer reads back. */
  readonly startMode?: string | null;
  readonly startWindow?: { readonly from?: Date | null; readonly to?: Date | null } | null;
  readonly extension?: OfeedAttributes;
}

export interface IofExportSplit {
  readonly controlCode: string;
  /** Seconds since the competitor's start; null when the punch is missing. */
  readonly timeSeconds: number | null;
}

export interface IofExportPerson {
  readonly ids: readonly IofIdValue[];
  readonly family: string;
  readonly given: string;
  readonly sex?: 'F' | 'M' | null;
  /** ISO 3166-1 alpha-3. */
  readonly nationality?: string | null;
}

export interface IofExportCompetitor {
  readonly key: string;
  readonly classKey: string;
  readonly entryId?: IofIdValue | null;
  readonly person: IofExportPerson;
  readonly organisation?: IofExportOrganisation | null;
  readonly bibNumber?: string | number | null;
  readonly startTime?: Date | null;
  readonly finishTime?: Date | null;
  /** Official time in seconds. */
  readonly timeSeconds?: number | null;
  readonly status: IofResultStatus;
  readonly card?: string | number | null;
  readonly punchingSystem?: string | null;
  /** Splits in course order. */
  readonly splits?: readonly IofExportSplit[];
  readonly team?: { readonly key: string; readonly leg?: number | null } | null;
  readonly entryTime?: Date | null;
  readonly extension?: OfeedAttributes;
}

export interface IofExportTeam {
  readonly key: string;
  readonly classKey: string;
  readonly entryId?: IofIdValue | null;
  readonly name: string;
  readonly organisation?: IofExportOrganisation | null;
  readonly bibNumber?: string | number | null;
  readonly extension?: OfeedAttributes;
}

export interface IofExportMap {
  readonly id: number;
  readonly scale: number;
  readonly topLeft: IofMapPosition;
  readonly bottomRight: IofMapPosition;
  readonly extension?: OfeedAttributes;
}

export interface IofExportControl {
  readonly code: string;
  readonly type?: IofControlType | null;
  readonly name?: string | null;
  readonly position?: IofGeoPosition | null;
  readonly mapPosition?: IofMapPosition | null;
  readonly extension?: OfeedAttributes;
}

export interface IofExportCourseControl {
  readonly controlCode: string;
  readonly type?: IofControlType | null;
  readonly mapText?: string | null;
  readonly mapTextPosition?: IofMapPosition | null;
  readonly legLength?: number | null;
  readonly score?: number | null;
  readonly randomOrder?: boolean;
  readonly specialInstruction?: IofSpecialInstruction | null;
  readonly tapedRouteLength?: number | null;
}

export interface IofExportCourse {
  readonly id?: IofIdValue | null;
  readonly name: string;
  readonly courseFamily?: string | null;
  readonly length?: number | null;
  readonly climb?: number | null;
  readonly mapId?: number | null;
  readonly numberOfCompetitors?: number | null;
  readonly controls: readonly IofExportCourseControl[];
  readonly extension?: OfeedAttributes;
}

export interface IofExportClassCourseAssignment {
  readonly classId?: IofIdValue | null;
  readonly className: string;
  readonly courseName: string;
  readonly courseFamily?: string | null;
  readonly numberOfCompetitors?: number | null;
}

/** Common header of every document. */
export interface IofExportHeader {
  /** `OFeed <version>`. */
  readonly creator: string;
  readonly createTime: Date;
  /** IANA time zone of the event; all instants are written in it. */
  readonly timeZone: string;
  /** Fraction digits of start and finish times (0 seconds, 1 tenths, 2 hundredths). */
  readonly timeFractionDigits?: number;
  readonly event: IofExportEvent;
}

export interface IofStartListInput extends IofExportHeader {
  readonly classes: readonly IofExportClass[];
  readonly competitors: readonly IofExportCompetitor[];
  readonly teams?: readonly IofExportTeam[];
}

export type IofResultListInput = IofStartListInput;

export interface IofEntryListInput extends IofExportHeader {
  readonly classes: readonly IofExportClass[];
  readonly competitors: readonly IofExportCompetitor[];
}

export interface IofCourseDataInput extends IofExportHeader {
  readonly maps: readonly IofExportMap[];
  readonly controls: readonly IofExportControl[];
  readonly courses: readonly IofExportCourse[];
  readonly classAssignments: readonly IofExportClassCourseAssignment[];
}
