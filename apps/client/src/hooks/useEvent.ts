import { gql } from '@apollo/client';
import { useQuery } from '@apollo/client/react';
import { Event, EventQueryData, EventQueryVariables } from '../types/event';

const GET_EVENT = gql`
  query Event($eventId: String!) {
    event(id: $eventId) {
      id
      sportId
      slug
      name
      featuredImage
      organizer
      location
      country {
        countryCode
        countryName
      }
      sport {
        id
        name
      }
      date
      timezone
      discipline
      externalSource
      externalEventId
      dataSource
      entriesOpenAt
      entriesCloseAt
      resultsOfficialAt
      resultsOfficialManuallySetAt
      ranking
      coefRanking
      eventFormat
      defaultStartMode
      relay
      published
      createdById
      classes {
        id
        name
        length
        climb
        resultListMode
        course {
          id
          name
          length
          climb
        }
      }
      user {
        id
        firstname
        lastname
      }
      statusSummary {
        primary
        lifecycle
        results
        entries
        entriesConfigured
        officialResultsUrl
        officialResultsSource
        resultsOfficialAt
        resultsOfficialCheckedAt
      }
    }
  }
`;

export const useEvent = (eventId: string) => {
  const { data, loading, error, refetch } = useQuery<
    EventQueryData,
    EventQueryVariables
  >(GET_EVENT, {
    variables: { eventId },
    skip: !eventId,
  });

  return {
    event: data?.event as Event | undefined,
    loading,
    error,
    refetch,
  };
};
