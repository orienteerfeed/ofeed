import { gql } from '@apollo/client';
import type {
  StartDrawMethodValue,
  StartListRevisionStatusValue,
} from '@repo/shared';

export interface StartListSummary {
  id: string;
  revision: number;
  status: StartListRevisionStatusValue;
  seed: string;
  rulesetId: string;
  rulesetVersion: string;
  competitionLevel: string | null;
  compliant: boolean;
  assignmentCount: number;
  vacancyCount: number;
  blockingCount: number;
  warningCount: number;
  createdAt: string;
  publishedAt: string | null;
  lockedAt: string | null;
}

export interface StartListClassConfig {
  classId: number;
  className: string | null;
  corridorId: string;
  intervalSeconds: number;
  drawMethod: StartDrawMethodValue;
  firstStart: string | null;
  vacantSlotsBefore: number;
  vacantSlotsAfter: number;
  /** Control code of the first control, or `course:<id>`; null when unknown. */
  firstControl: string | null;
}

export interface StartListStart {
  competitorId: number;
  classId: number;
  corridorId: string;
  startTime: string;
  bibNumber: number | null;
  pinned: boolean;
  firstname: string | null;
  lastname: string | null;
  organisation: string | null;
  organisationId: number | null;
}

export interface StartListUnassigned {
  competitorId: number;
  classId: number;
  firstname: string;
  lastname: string;
  organisation: string | null;
}

export interface StartListVacancy {
  classId: number;
  corridorId: string;
  startTime: string;
}

export interface StartListViolation {
  code: string;
  strength: string;
  blocking: boolean;
  message: string;
  suggestion: string | null;
  classIds: number[];
  competitorIds: number[];
  corridorIds: string[];
}

export interface StartListRevision {
  id: string;
  summary: StartListSummary;
  contentHash: string;
  inputChanged: boolean;
  zeroTime: string;
  /** Empty when the event has one start. */
  startDefinitions: { id: string; name: string; firstStart: string | null }[];
  corridors: {
    id: string;
    name: string;
    startLocationId: string | null;
    maxPerStart: number | null;
  }[];
  skippedClassIds: number[];
  classes: StartListClassConfig[];
  firstBibNumber: number | null;
  starts: StartListStart[];
  vacancies: StartListVacancy[];
  unassigned: StartListUnassigned[];
  violations: StartListViolation[];
}

export interface StartListSetup {
  zeroTime: string;
  canPublish: boolean;
  blockedBy:
    'EXTERNAL_SOURCE' | 'EXTERNAL_START_LIST' | 'NO_DATA_SOURCE' | null;
  rulesetId: string | null;
  competitionLevel: string | null;
  rulesets: {
    id: string;
    version: string;
    nameCs: string;
    nameEn: string;
    drawMethods: StartDrawMethodValue[];
    defaultDrawMethod: StartDrawMethodValue;
  }[];
  classes: {
    classId: number;
    className: string;
    courseId: number | null;
    courseName: string | null;
    competitorCount: number;
    /** Start of the class (class setting); empty for the unnamed start. */
    startName: string;
    windowFrom: string | null;
    windowTo: string | null;
  }[];
}

export interface RevisionVariables {
  eventId: string;
  revision: number;
}

const SUMMARY_FIELDS = gql`
  fragment StartListSummaryFields on StartListRevisionSummary {
    id
    revision
    status
    seed
    rulesetId
    rulesetVersion
    competitionLevel
    compliant
    assignmentCount
    vacancyCount
    blockingCount
    warningCount
    createdAt
    publishedAt
    lockedAt
  }
`;

export const START_LIST_REVISIONS = gql`
  query StartListRevisions($eventId: String!) {
    startListRevisions(eventId: $eventId) {
      ...StartListSummaryFields
    }
  }
  ${SUMMARY_FIELDS}
`;

export const START_LIST_REVISION = gql`
  query StartListRevision($eventId: String!, $revision: Int!) {
    startListRevision(eventId: $eventId, revision: $revision) {
      id
      summary {
        ...StartListSummaryFields
      }
      contentHash
      inputChanged
      zeroTime
      startDefinitions {
        id
        name
        firstStart
      }
      corridors {
        id
        name
        startLocationId
        maxPerStart
      }
      skippedClassIds
      classes {
        classId
        className
        corridorId
        intervalSeconds
        drawMethod
        firstStart
        vacantSlotsBefore
        vacantSlotsAfter
        firstControl
      }
      firstBibNumber
      starts {
        competitorId
        classId
        corridorId
        startTime
        bibNumber
        pinned
        firstname
        lastname
        organisation
        organisationId
      }
      vacancies {
        classId
        corridorId
        startTime
      }
      unassigned {
        competitorId
        classId
        firstname
        lastname
        organisation
      }
      violations {
        code
        strength
        blocking
        message
        suggestion
        classIds
        competitorIds
        corridorIds
      }
    }
  }
  ${SUMMARY_FIELDS}
`;

export const START_LIST_SETUP = gql`
  query StartListSetup($eventId: String!) {
    startListSetup(eventId: $eventId) {
      zeroTime
      canPublish
      blockedBy
      rulesetId
      competitionLevel
      rulesets {
        id
        version
        nameCs
        nameEn
        drawMethods
        defaultDrawMethod
      }
      classes {
        classId
        className
        courseId
        courseName
        competitorCount
        startName
        windowFrom
        windowTo
      }
    }
  }
`;

// Mutations return only the key: the page reads the revision again, so it also
// shows what somebody else changed meanwhile.
export const GENERATE_START_LIST = gql`
  mutation GenerateStartList($input: GenerateStartListInput!) {
    generateStartList(input: $input) {
      id
      summary {
        id
        revision
      }
    }
  }
`;

export const UPDATE_START_LIST = gql`
  mutation UpdateStartListRevision(
    $eventId: String!
    $revision: Int!
    $contentHash: String!
    $changes: [StartListChangeInput!]!
  ) {
    updateStartListRevision(
      eventId: $eventId
      revision: $revision
      contentHash: $contentHash
      changes: $changes
    ) {
      id
    }
  }
`;

export const REVALIDATE_START_LIST = gql`
  mutation RevalidateStartListRevision($eventId: String!, $revision: Int!) {
    revalidateStartListRevision(eventId: $eventId, revision: $revision) {
      id
    }
  }
`;

export const PUBLISH_START_LIST = gql`
  mutation PublishStartListRevision(
    $eventId: String!
    $revision: Int!
    $contentHash: String!
    $replaceLocked: Boolean!
  ) {
    publishStartListRevision(
      eventId: $eventId
      revision: $revision
      contentHash: $contentHash
      replaceLocked: $replaceLocked
    ) {
      id
    }
  }
`;

export const LOCK_START_LIST = gql`
  mutation LockStartListRevision($eventId: String!, $revision: Int!) {
    lockStartListRevision(eventId: $eventId, revision: $revision) {
      id
    }
  }
`;
