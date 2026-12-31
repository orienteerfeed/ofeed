import { gql } from '@apollo/client';

export const RACE_REPORT = gql`
  query RaceReport($eventId: String!, $competitorId: Int!) {
    raceReport(eventId: $eventId, competitorId: $competitorId) {
      eventId
      eventName
      classId
      className
      competitor {
        id
        firstname
        lastname
        organisation
        status
      }
      result {
        timeSeconds
        position
        rankedCount
      }
      unavailableReason
      splitsPublishAt
      summary {
        totalEstimatedLoss
        timeWithoutLosses
        lossReason
        adjustedTimeReason
      }
      legs {
        index
        from
        to
        duration
        cumulative
        legRank
        legRankCount
        best
        sampleSize
        estimatedLoss
        lossShare
        position
        positionCount
      }
      topLossLegs
      strongestLegs {
        index
        percentFaster
      }
      progressionReason
      insights {
        code
        percent
        count
        places
        control
      }
      methodology {
        minReferenceSample
      }
      classCompetitors {
        id
        firstname
        lastname
      }
    }
  }
`;

export const MY_RACE_COMPETITOR = gql`
  query MyRaceCompetitor($eventId: String!) {
    myRaceCompetitorId(eventId: $eventId)
  }
`;
