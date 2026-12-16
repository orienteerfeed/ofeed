import { gql } from '@apollo/client';

export const EVENT_CLASSES = gql`
  query EventClassesSettings($eventId: String!) {
    eventClasses(eventId: $eventId) {
      id
      name
      maxNumberOfCompetitors
      competitorsCount
      minAge
      maxAge
      minTeamMembers
      maxTeamMembers
      sex
      resultListMode
      fee
      lateEntryFeeDisabled
      awardedPlaces
      startMode
      startName
      startWindowFrom
      startWindowTo
    }
  }
`;

export const CLASS_UPDATE = gql`
  mutation ClassUpdate($input: UpdateClassInput!) {
    classUpdate(input: $input) {
      message
    }
  }
`;

export const CLASS_DELETE = gql`
  mutation ClassDelete($eventId: String!, $classId: Int!) {
    classDelete(eventId: $eventId, classId: $classId) {
      message
    }
  }
`;

export const LOAD_CLASS_DEFINITIONS_FROM_EXTERNAL_SYSTEM = gql`
  mutation LoadClassDefinitionsFromExternalSystem($eventId: String!) {
    loadClassDefinitionsFromExternalSystem(eventId: $eventId) {
      message
    }
  }
`;
