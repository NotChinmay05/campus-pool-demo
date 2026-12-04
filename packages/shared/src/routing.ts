/**
 * Route densification for the matching engine (APP.md 7.1).
 *
 * These functions are pure: the API calls them after routing and the matching
 * engine indexes the returned nodes. Keeping them here means the API, mobile
 * preview and tests use exactly the same spacing rules.
 */

import { cellKeyForPoint, haversineDistanceM, type LatLng } from './geo.js';

/** Default node spacing from APP.md 7.1 (`nodeSpacingM`). */
export const DEFAULT_NODE_SPACING_M = 50;

/** One node of a densified route, ordered from start (`seq = 1`). */
export interface RouteNode {
  seq: number;
  lat: number;
  lng: number;
  /** Distance from the route start along the polyline, in metres. */
  cumDistM: number;
  /** Time from the route start, interpolated from segment durations. */
  cumTimeS: number;
}

/** A route node plus the inverted-index term used in `route_nodes`. */
export interface IndexedRouteNode extends RouteNode {
  cellKey: string;
}

export interface DensifyRouteOptions {
  /** Distance between emitted nodes. Must be positive; defaults to 50 m. */
  spacingM?: number;
  /** OSRM per-segment distances (metres), length `geometry.length - 1`. */
  segmentDistancesM?: readonly number[];
  /** OSRM per-segment durations (seconds), length `geometry.length - 1`. */
  segmentDurationsS?: readonly number[];
  /** Used only when per-segment durations are unavailable. */
  totalDurationS?: number;
}

function usableSegments(
  values: readonly number[] | undefined,
  expected: number,
): values is readonly number[] {
  return (
    Array.isArray(values) &&
    values.length === expected &&
    values.every((value) => Number.isFinite(value) && value >= 0)
  );
}

function segmentLengths(geometry: readonly LatLng[], options: DensifyRouteOptions): number[] {
  const expected = geometry.length - 1;
  if (usableSegments(options.segmentDistancesM, expected)) {
    return [...options.segmentDistancesM];
  }
  return geometry.slice(1).map((point, index) => haversineDistanceM(geometry[index]!, point));
}

function segmentDurations(
  geometry: readonly LatLng[],
  lengths: readonly number[],
  options: DensifyRouteOptions,
): number[] {
  if (usableSegments(options.segmentDurationsS, lengths.length)) {
    return [...options.segmentDurationsS];
  }

  const total = lengths.reduce((sum, length) => sum + length, 0);
  const duration = options.totalDurationS;
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0 || total <= 0) {
    return lengths.map(() => 0);
  }
  // Spread the route duration over the segments in proportion to distance.
  return lengths.map((length) => (length / total) * duration);
}

/**
 * Densifies a polyline into nodes at `spacingM` intervals, always including the
 * first and last point. Interpolates `cumDistM` and `cumTimeS`.
 *
 * A zero-length route (all points identical) yields a single node; otherwise a
 * two-point route yields at least the start and end nodes.
 */
export function densifyRoute(
  geometry: readonly LatLng[],
  options: DensifyRouteOptions = {},
): RouteNode[] {
  if (geometry.length < 2) {
    throw new Error('A route needs at least two geometry points.');
  }

  const spacingM = options.spacingM ?? DEFAULT_NODE_SPACING_M;
  if (!Number.isFinite(spacingM) || spacingM <= 0) {
    throw new Error('spacingM must be a positive finite number.');
  }

  const lengths = segmentLengths(geometry, options);
  const durations = segmentDurations(geometry, lengths, options);

  const vertexDistances: number[] = [0];
  const vertexTimes: number[] = [0];
  for (let index = 0; index < lengths.length; index += 1) {
    vertexDistances.push(vertexDistances[index]! + lengths[index]!);
    vertexTimes.push(vertexTimes[index]! + durations[index]!);
  }

  const totalDistance = vertexDistances[vertexDistances.length - 1]!;
  const totalTime = vertexTimes[vertexTimes.length - 1]!;

  if (totalDistance <= 0) {
    const first = geometry[0]!;
    return [{ seq: 1, lat: first.lat, lng: first.lng, cumDistM: 0, cumTimeS: 0 }];
  }

  const targets: number[] = [];
  for (let distance = 0; distance < totalDistance; distance += spacingM) {
    targets.push(distance);
  }
  targets.push(totalDistance);

  const nodes: RouteNode[] = [];
  let segment = 0;

  for (const target of targets) {
    // Move to the segment that contains the target. `target` never decreases,
    // so this pointer walks the polyline once.
    while (
      segment < lengths.length - 1 &&
      vertexDistances[segment + 1]! < target
    ) {
      segment += 1;
    }

    const startDistance = vertexDistances[segment]!;
    const segmentLength = lengths[segment]!;
    const ratio = segmentLength > 0 ? (target - startDistance) / segmentLength : 0;
    const start = geometry[segment]!;
    const end = geometry[segment + 1]!;
    const startTime = vertexTimes[segment]!;
    const segmentDuration = durations[segment]!;

    nodes.push({
      seq: nodes.length + 1,
      lat: start.lat + (end.lat - start.lat) * ratio,
      lng: start.lng + (end.lng - start.lng) * ratio,
      cumDistM: target,
      cumTimeS: startTime + segmentDuration * ratio,
    });
  }

  // Guard against floating-point drift at the final target.
  const last = nodes[nodes.length - 1]!;
  last.cumDistM = totalDistance;
  last.cumTimeS = totalTime;

  return nodes;
}

/**
 * Adds the inverted-index term (`cell_key`) to each node using the same
 * projection and formula as the query side (APP.md 7.1 step 4).
 */
export function indexRouteNodes(
  nodes: readonly RouteNode[],
  center: LatLng,
  cellSizeM: number = DEFAULT_NODE_SPACING_M,
): IndexedRouteNode[] {
  return nodes.map((node) => ({
    ...node,
    cellKey: cellKeyForPoint({ lat: node.lat, lng: node.lng }, center, cellSizeM),
  }));
}
