/**
 * Pure parsing helpers for IOF CourseData XML payloads.
 *
 * No DB access and no side effects — the parser turns the xml2js-parsed object
 * (attrkey `ATTR`, `explicitArray: true`) into the structured intermediate
 * representation consumed by `course.import.service.ts`. This keeps the
 * transformation logic directly unit-testable without Prisma mocking.
 *
 * IOF raceNumber is intentionally ignored: we iterate every `RaceCourseData`
 * entry but never store or use the race number.
 */

import { ValidationError } from '../../exceptions/index.js';
import type {
  ControlType,
  CourseControlInstruction,
  MapPositionUnit,
} from '../../generated/prisma/enums.js';
import {
  getIofFloatValue,
  getIofIntegerValue,
  getIofTextValue,
} from '../upload/upload.iof.helpers.js';

export function mapControlType(value?: string): ControlType {
  switch (value) {
    case 'Start':
      return 'START';
    case 'Finish':
      return 'FINISH';
    case 'CrossingPoint':
      return 'CROSSING_POINT';
    case 'EndOfMarkedRoute':
      return 'END_OF_MARKED_ROUTE';
    case 'Control':
    default:
      return 'CONTROL';
  }
}

export function mapMapPositionUnit(value?: string): MapPositionUnit {
  switch (value) {
    case 'px':
      return 'PX';
    case 'mm':
    default:
      return 'MM';
  }
}

export function mapCourseControlInstruction(value?: string): CourseControlInstruction {
  switch (value) {
    case 'TapedRoute':
      return 'TAPED_ROUTE';
    case 'FunnelTapedRoute':
      return 'FUNNEL_TAPED_ROUTE';
    case 'MandatoryCrossingPoint':
      return 'MANDATORY_CROSSING_POINT';
    case 'MandatoryOutOfBoundsAreaPassage':
      return 'MANDATORY_OUT_OF_BOUNDS_AREA_PASSAGE';
    case 'None':
    default:
      return 'NONE';
  }
}

export type ParsedCourseMap = {
  externalId: string | null;
  scale: number | null;
  mapTopLeftX: number | null;
  mapTopLeftY: number | null;
  mapBottomRightX: number | null;
  mapBottomRightY: number | null;
  mapPositionUnit: MapPositionUnit;
};

export type ParsedControl = {
  code: string;
  type: ControlType;
  name: string | null;
  latitude: number | null;
  longitude: number | null;
  altitude: number | null;
  mapX: number | null;
  mapY: number | null;
  mapUnit: MapPositionUnit;
  positions: { mapExternalId: string; x: number; y: number }[];
};

export type ParsedCourseControl = {
  sequence: number;
  controlCode: string;
  type: ControlType | null;
  mapText: string | null;
  mapTextX: number | null;
  mapTextY: number | null;
  mapTextUnit: MapPositionUnit | null;
  legLength: number | null;
  score: number | null;
  randomOrder: boolean;
  specialInstruction: CourseControlInstruction;
  tapedRouteLength: number | null;
};

export type ParsedCourse = {
  externalId: string | null;
  name: string;
  courseFamily: string | null;
  length: number | null;
  climb: number | null;
  controlsCount: number | null;
  externalMapId: string | null;
  courseControls: ParsedCourseControl[];
};

export type ParsedClassCourseAssignment = {
  className: string | null;
  courseName: string | null;
  courseFamily: string | null;
};

export type ParsedCourseData = {
  maps: ParsedCourseMap[];
  controls: ParsedControl[];
  courses: ParsedCourse[];
  assignments: ParsedClassCourseAssignment[];
};

type XmlNode = Record<string, unknown>;

function firstNode(value: unknown): XmlNode | undefined {
  if (Array.isArray(value)) {
    const candidate = value[0];
    return candidate && typeof candidate === 'object' ? (candidate as XmlNode) : undefined;
  }
  return value && typeof value === 'object' ? (value as XmlNode) : undefined;
}

function asArray(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function getAttr(node: XmlNode | undefined): Record<string, string | undefined> {
  if (!node) return {};
  const attr = node.ATTR;
  return attr && typeof attr === 'object' ? (attr as Record<string, string | undefined>) : {};
}

function parseMap(map: XmlNode): ParsedCourseMap {
  const topLeft = getAttr(firstNode(map.MapPositionTopLeft));
  const bottomRight = getAttr(firstNode(map.MapPositionBottomRight));
  const unit = topLeft.unit ?? bottomRight.unit;

  return {
    externalId: getIofTextValue(map.Id) ?? null,
    scale: getIofFloatValue(map.Scale),
    mapTopLeftX: getIofFloatValue(topLeft.x),
    mapTopLeftY: getIofFloatValue(topLeft.y),
    mapBottomRightX: getIofFloatValue(bottomRight.x),
    mapBottomRightY: getIofFloatValue(bottomRight.y),
    mapPositionUnit: mapMapPositionUnit(unit),
  };
}

function finiteCoordinate(raw?: string): number | null {
  const normalized = raw?.trim();
  if (!normalized || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(normalized)) {
    return null;
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

function parseControl(node: XmlNode, map: ParsedCourseMap | undefined): ParsedControl {
  const code = getIofTextValue(node.Id);
  if (!code) {
    throw new ValidationError('IOF CourseData: <Control> is missing required <Id>.');
  }

  const geo = firstNode(node.Position);
  const position = getAttr(geo);
  const mapNode = firstNode(node.MapPosition);
  const mapPosition = getAttr(mapNode);
  const lat = finiteCoordinate(position.lat);
  const lng = finiteCoordinate(position.lng);
  const altitude = finiteCoordinate(position.alt);
  const x = finiteCoordinate(mapPosition.x);
  const y = finiteCoordinate(mapPosition.y);
  if (
    node.Position !== undefined &&
    (lat === null ||
      lng === null ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180 ||
      (position.alt !== undefined && altitude === null))
  ) {
    throw new ValidationError(`IOF CourseData: invalid GPS Position for control "${code}".`);
  }
  if (
    node.MapPosition !== undefined &&
    (x === null ||
      y === null ||
      (mapPosition.unit !== undefined && mapPosition.unit !== 'mm' && mapPosition.unit !== 'px'))
  ) {
    throw new ValidationError(`IOF CourseData: invalid MapPosition for control "${code}".`);
  }
  const mapUnit = mapPosition.unit
    ? mapMapPositionUnit(mapPosition.unit)
    : (map?.mapPositionUnit ?? 'MM');

  return {
    code,
    type: mapControlType(getAttr(node).type),
    name: getIofTextValue(node.Name) ?? null,
    latitude: lat,
    longitude: lng,
    altitude,
    mapX: x,
    mapY: y,
    mapUnit,
    // IOF MapPosition has no map reference. Associate it only when the map
    // can be resolved unambiguously and the coordinate units agree.
    positions:
      map?.externalId && map.mapPositionUnit === mapUnit && x !== null && y !== null
        ? [{ mapExternalId: map.externalId, x, y }]
        : [],
  };
}

function parseCourseControl(
  node: XmlNode,
  sequence: number,
  courseName: string,
): ParsedCourseControl {
  const controlNodes = asArray(node.Control);
  if (controlNodes.length === 0) {
    throw new ValidationError(
      `IOF CourseData: CourseControl #${sequence} in course "${courseName}" has no <Control>.`,
    );
  }
  if (controlNodes.length > 1) {
    // Alternative / forked controls are not supported in the simplified model.
    throw new ValidationError(
      `IOF CourseData: CourseControl #${sequence} in course "${courseName}" lists multiple ` +
        '<Control> values. Alternative controls are not supported.',
    );
  }

  const controlCode = getIofTextValue(controlNodes[0]);
  if (!controlCode) {
    throw new ValidationError(
      `IOF CourseData: CourseControl #${sequence} in course "${courseName}" has an empty <Control>.`,
    );
  }

  const attr = getAttr(node);
  const mapTextPosition = getAttr(firstNode(node.MapTextPosition));

  return {
    sequence,
    controlCode,
    type: attr.type ? mapControlType(attr.type) : null,
    mapText: getIofTextValue(node.MapText) ?? null,
    mapTextX: getIofFloatValue(mapTextPosition.x),
    mapTextY: getIofFloatValue(mapTextPosition.y),
    mapTextUnit: mapTextPosition.unit ? mapMapPositionUnit(mapTextPosition.unit) : null,
    legLength: getIofFloatValue(node.LegLength),
    score: getIofFloatValue(node.Score),
    randomOrder: attr.randomOrder === 'true',
    specialInstruction: mapCourseControlInstruction(attr.specialInstruction),
    tapedRouteLength: getIofFloatValue(attr.tapedRouteLength),
  };
}

function parseCourse(node: XmlNode): ParsedCourse {
  const name = getIofTextValue(node.Name);
  if (!name) {
    throw new ValidationError('IOF CourseData: <Course> is missing required <Name>.');
  }

  const courseControls = asArray(node.CourseControl).map((cc, index) =>
    parseCourseControl(cc as XmlNode, index + 1, name),
  );

  return {
    externalId: getIofTextValue(node.Id) ?? null,
    name,
    courseFamily: getIofTextValue(node.CourseFamily) ?? null,
    length: getIofFloatValue(node.Length),
    climb: getIofFloatValue(node.Climb),
    controlsCount: getIofIntegerValue(node.NumberOfControls),
    externalMapId: getIofTextValue(node.MapId) ?? null,
    courseControls,
  };
}

function parseAssignment(node: XmlNode): ParsedClassCourseAssignment {
  return {
    className: getIofTextValue(node.ClassName) ?? null,
    courseName: getIofTextValue(node.CourseName) ?? null,
    courseFamily: getIofTextValue(node.CourseFamily) ?? null,
  };
}

/**
 * Transforms a parsed IOF CourseData document into the structured intermediate
 * representation. Aggregates across every `RaceCourseData` block while ignoring
 * raceNumber. Shared controls are de-duplicated by code while retaining their
 * explicit per-map coordinates. Conflicting positions are rejected rather than
 * guessing which value belongs to the physical control.
 */
export function parseCourseData(parsedXml: unknown): ParsedCourseData {
  const root = parsedXml && typeof parsedXml === 'object' ? (parsedXml as XmlNode) : {};
  const courseData = firstNode(root.CourseData);
  if (!courseData) {
    throw new ValidationError('IOF CourseData: root element <CourseData> not found.');
  }

  const maps: ParsedCourseMap[] = [];
  const controls: ParsedControl[] = [];
  const controlByCode = new Map<string, ParsedControl>();
  const mapsById = new Map<string, ParsedCourseMap>();
  const conflictingFlatPositions = new Set<string>();
  const courses: ParsedCourse[] = [];
  const assignments: ParsedClassCourseAssignment[] = [];

  for (const raceRaw of asArray(courseData.RaceCourseData)) {
    const race = raceRaw as XmlNode;

    const raceMaps = asArray(race.Map).map((map) => parseMap(map as XmlNode));
    const raceCourses = asArray(race.Course).map((course) => parseCourse(course as XmlNode));

    for (const map of raceMaps) {
      const known = map.externalId ? mapsById.get(map.externalId) : undefined;
      if (known) {
        if (JSON.stringify(known) !== JSON.stringify(map)) {
          throw new ValidationError(
            `IOF CourseData: map "${map.externalId}" has conflicting definitions.`,
          );
        }
        continue;
      }
      maps.push(map);
      if (map.externalId) mapsById.set(map.externalId, map);
    }

    for (const controlRaw of asArray(race.Control)) {
      const node = controlRaw as XmlNode;
      const code = getIofTextValue(node.Id);
      const uses = raceCourses.filter((course) =>
        course.courseControls.some((step) => step.controlCode === code),
      );
      const declaredMap = uses[0]?.externalMapId;
      const soleMap = raceMaps.length === 1 ? raceMaps[0] : undefined;
      const linkedMap =
        soleMap &&
        uses.every((course) => !course.externalMapId || course.externalMapId === soleMap.externalId)
          ? soleMap
          : declaredMap && uses.every((course) => course.externalMapId === declaredMap)
            ? raceMaps.find((map) => map.externalId === declaredMap)
            : undefined;
      const control = parseControl(node, linkedMap);
      const existing = controlByCode.get(control.code);
      if (!existing) {
        controlByCode.set(control.code, control);
        controls.push(control);
        continue;
      }

      if (existing.latitude === null && control.latitude !== null) {
        existing.latitude = control.latitude;
        existing.longitude = control.longitude;
        existing.altitude = control.altitude;
      } else if (existing.latitude !== null && control.latitude !== null) {
        if (existing.latitude !== control.latitude || existing.longitude !== control.longitude) {
          throw new ValidationError(
            `IOF CourseData: control "${control.code}" has conflicting GPS positions.`,
          );
        }
        existing.altitude ??= control.altitude;
      }
      for (const position of control.positions) {
        const previous = existing.positions.find((p) => p.mapExternalId === position.mapExternalId);
        if (!previous) existing.positions.push(position);
        else if (previous.x !== position.x || previous.y !== position.y) {
          throw new ValidationError(
            `IOF CourseData: control "${control.code}" has conflicting positions on map "${position.mapExternalId}".`,
          );
        }
      }
      if (control.mapX !== null && !conflictingFlatPositions.has(control.code)) {
        if (existing.mapX === null) {
          existing.mapX = control.mapX;
          existing.mapY = control.mapY;
          existing.mapUnit = control.mapUnit;
        } else if (
          existing.mapX !== control.mapX ||
          existing.mapY !== control.mapY ||
          existing.mapUnit !== control.mapUnit
        ) {
          // A single coordinate pair is not sufficient across different maps.
          existing.mapX = null;
          existing.mapY = null;
          conflictingFlatPositions.add(control.code);
        }
      }
    }

    courses.push(...raceCourses);

    for (const assignmentRaw of asArray(race.ClassCourseAssignment)) {
      assignments.push(parseAssignment(assignmentRaw as XmlNode));
    }
  }

  return { maps, controls, courses, assignments };
}
