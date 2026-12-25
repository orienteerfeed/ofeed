import { gql } from '@apollo/client';

export type EventReportType =
  'START_LIST' | 'RESULTS' | 'SPLITS' | 'ON_COURSE' | 'PAYMENTS';
export type OnCourseReason = 'STARTED' | 'EXPECTED' | 'UNKNOWN_START';

export interface ReportClass {
  id: number;
  name: string;
  length: number | null;
  climb: number | null;
  controlsCount: number | null;
  resultListMode: string | null;
  startPlace: string | null;
  teams: boolean;
  controls: string[];
}

export interface ReportCompetitor {
  id: number;
  classId: number;
  firstname: string;
  lastname: string;
  organisation: string | null;
  registration: string;
  card: number | null;
  bibNumber: number | null;
  startTime: string | null;
  team: string | null;
  leg: number | null;
  status: string;
  timeSeconds: number | null;
  rank: number | null;
  timeBehindSeconds: number | null;
  splits?: { controlCode: string; timeSeconds: number | null }[];
  onCourse: OnCourseReason | null;
  lastControl: string | null;
}

export interface ReportPayment {
  entryId: string;
  paymentReference: string;
  contactFirstname: string;
  contactLastname: string;
  currency: string;
  totalMinor: number;
  receivedMinor: number;
  outstandingMinor: number;
  competitors: string[];
}

export interface ReportVacancy {
  classId: number;
  startTime: string;
}

export interface EventReportData {
  type: EventReportType;
  generatedAt: string;
  timezone: string;
  /** Start 00. */
  zeroTime: string;
  resultsOfficialAt: string | null;
  classes: ReportClass[];
  competitors: ReportCompetitor[];
  vacancies: ReportVacancy[];
  payments: ReportPayment[];
}

export interface EventReportQuery {
  eventReport: EventReportData;
}
export interface EventReportVariables {
  eventId: string;
  type: EventReportType;
  splits: boolean;
}

// No ids are selected as cache keys on purpose: the same competitor has
// different fields per report, so reports are read with `no-cache`.
export const EVENT_REPORT = gql`
  query EventPrintReport(
    $eventId: String!
    $type: EventReportType!
    $splits: Boolean!
  ) {
    eventReport(eventId: $eventId, type: $type) {
      type
      generatedAt
      timezone
      zeroTime
      resultsOfficialAt
      classes {
        id
        name
        length
        climb
        controlsCount
        resultListMode
        startPlace
        teams
        controls
      }
      competitors {
        id
        classId
        firstname
        lastname
        organisation
        registration
        card
        bibNumber
        startTime
        team
        leg
        status
        timeSeconds
        rank
        timeBehindSeconds
        onCourse
        lastControl
        splits @include(if: $splits) {
          controlCode
          timeSeconds
        }
      }
      vacancies {
        classId
        startTime
      }
      payments {
        entryId
        paymentReference
        contactFirstname
        contactLastname
        currency
        totalMinor
        receivedMinor
        outstandingMinor
        competitors
      }
    }
  }
`;
