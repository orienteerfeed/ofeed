import { gql } from '@apollo/client';

import type { CourseClass, CourseRow, ControlRow } from './course-form';

export interface EventCoursesData {
  eventCourses: { controls: ControlRow[]; courses: CourseRow[] };
  eventClasses: CourseClass[] | null;
}

export interface CourseEditResult {
  id: number;
  updatedCompetitors: number;
}

export const EVENT_COURSES = gql`
  query EventCoursesSettings($eventId: String!) {
    eventCourses(eventId: $eventId) {
      controls {
        id
        code
        alternativeCode
        name
        radio
        courseNames
      }
      courses {
        id
        name
        length
        climb
        controlCodes
        classIds
      }
    }
    eventClasses(eventId: $eventId) {
      id
      name
    }
  }
`;

export const CONTROL_CREATE = gql`
  mutation ControlCreate($input: ControlCreateInput!) {
    controlCreate(input: $input) {
      id
      updatedCompetitors
    }
  }
`;

export const CONTROL_UPDATE = gql`
  mutation ControlUpdate($input: ControlUpdateInput!) {
    controlUpdate(input: $input) {
      id
      updatedCompetitors
    }
  }
`;

export const CONTROL_DELETE = gql`
  mutation ControlDelete($eventId: String!, $controlId: Int!) {
    controlDelete(eventId: $eventId, controlId: $controlId) {
      id
      updatedCompetitors
    }
  }
`;

export const COURSE_CREATE = gql`
  mutation CourseCreate($input: CourseCreateInput!) {
    courseCreate(input: $input) {
      id
      updatedCompetitors
    }
  }
`;

export const COURSE_UPDATE = gql`
  mutation CourseUpdate($input: CourseUpdateInput!) {
    courseUpdate(input: $input) {
      id
      updatedCompetitors
    }
  }
`;

export const COURSE_DELETE = gql`
  mutation CourseDelete($eventId: String!, $courseId: Int!) {
    courseDelete(eventId: $eventId, courseId: $courseId) {
      id
      updatedCompetitors
    }
  }
`;
