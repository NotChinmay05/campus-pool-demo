/**
 * Pure geographic helpers shared by the API, mobile app and tests.
 *
 * The local projection is the equirectangular approximation from APP.md 7.1:
 *   x = R * Δlng * cos(lat0)
 *   y = R * Δlat
 * around a fixed campus centre. It is only used for cell indexing, never for
 * distance scoring (which uses haversine).
 */

export interface LatLng {
  lat: number;
  lng: number;
}

export interface BoundingBox {
  minLat: number;
  minLng: number;
  maxLat: number;
  maxLng: number;
}

export interface LocalPoint {
  x: number;
  y: number;
}

export interface CellRange {
  ixMin: number;
  ixMax: number;
  iyMin: number;
  iyMax: number;
}

/** Mean Earth radius in metres. */
export const EARTH_RADIUS_M = 6_371_008.8;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

/** Great-circle distance in metres. */
export function haversineDistanceM(a: LatLng, b: LatLng): number {
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const dLat = lat2 - lat1;
  const dLng = toRadians(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Projects a point to local metres around `origin`. */
export function projectToLocalM(point: LatLng, origin: LatLng): LocalPoint {
  return {
    x: EARTH_RADIUS_M * toRadians(point.lng - origin.lng) * Math.cos(toRadians(origin.lat)),
    y: EARTH_RADIUS_M * toRadians(point.lat - origin.lat),
  };
}

function assertCellSize(cellSizeM: number): void {
  if (!Number.isFinite(cellSizeM) || cellSizeM <= 0) {
    throw new Error('cellSizeM must be a positive finite number');
  }
}

/**
 * Rounds to micrometres before taking the floor. A bounding box built from
 * metres can land a floating-point hair past a cell boundary; rounding keeps
 * the index lookup and the bbox range consistent at the boundary.
 */
function roundMicrometres(metres: number): number {
  return Math.round(metres * 1e6) / 1e6;
}

/** Integer cell indices for a point, using the same formula as the index. */
export function cellIndicesForPoint(
  point: LatLng,
  center: LatLng,
  cellSizeM: number,
): { ix: number; iy: number } {
  assertCellSize(cellSizeM);
  const local = projectToLocalM(point, center);
  return {
    ix: Math.floor(roundMicrometres(local.x) / cellSizeM),
    iy: Math.floor(roundMicrometres(local.y) / cellSizeM),
  };
}

/** The inverted-index term for a point (`floor(x/cell) + ":" + floor(y/cell)`). */
export function cellKeyForPoint(point: LatLng, center: LatLng, cellSizeM: number): string {
  const { ix, iy } = cellIndicesForPoint(point, center, cellSizeM);
  return `${ix}:${iy}`;
}

/** Square bounding box of side `2 * radiusM` around a point. */
export function boundingBoxAround(point: LatLng, radiusM: number): BoundingBox {
  if (!Number.isFinite(radiusM) || radiusM < 0) {
    throw new Error('radiusM must be a non-negative finite number');
  }
  // Convert metres to degrees around this latitude. Using the same spherical
  // radius as haversine keeps the box slightly conservative near the poles.
  const latDelta = (radiusM / EARTH_RADIUS_M) * (180 / Math.PI);
  const cosLat = Math.max(Math.cos(toRadians(point.lat)), 1e-6);
  const lngDelta = (radiusM / (EARTH_RADIUS_M * cosLat)) * (180 / Math.PI);
  return {
    minLat: point.lat - latDelta,
    maxLat: point.lat + latDelta,
    minLng: point.lng - lngDelta,
    maxLng: point.lng + lngDelta,
  };
}

/** Converts a bounding box to the inclusive range of cell indices that covers it. */
export function cellRangeForBoundingBox(
  bbox: BoundingBox,
  center: LatLng,
  cellSizeM: number,
): CellRange {
  assertCellSize(cellSizeM);
  // A bounding box built from metres can land a floating-point hair inside a
  // cell boundary (400 m / 50 m = 7.999…). Rounding to micrometres keeps the
  // range inclusive and consistent with cellIndicesForPoint.
  const southWest = projectToLocalM({ lat: bbox.minLat, lng: bbox.minLng }, center);
  const northEast = projectToLocalM({ lat: bbox.maxLat, lng: bbox.maxLng }, center);
  return {
    ixMin: Math.floor(roundMicrometres(Math.min(southWest.x, northEast.x)) / cellSizeM),
    ixMax: Math.floor(roundMicrometres(Math.max(southWest.x, northEast.x)) / cellSizeM),
    iyMin: Math.floor(roundMicrometres(Math.min(southWest.y, northEast.y)) / cellSizeM),
    iyMax: Math.floor(roundMicrometres(Math.max(southWest.y, northEast.y)) / cellSizeM),
  };
}

/** All cell keys in an inclusive cell range (row-major order). */
export function cellKeysForRange(range: CellRange): string[] {
  const keys: string[] = [];
  for (let iy = range.iyMin; iy <= range.iyMax; iy += 1) {
    for (let ix = range.ixMin; ix <= range.ixMax; ix += 1) {
      keys.push(`${ix}:${iy}`);
    }
  }
  return keys;
}

/**
 * Cell keys covering the square search area around a point. The caller still
 * applies the exact haversine refinement described in APP.md 7.3.
 */
export function cellKeysForRadius(
  point: LatLng,
  radiusM: number,
  center: LatLng,
  cellSizeM: number,
): string[] {
  return cellKeysForRange(cellRangeForBoundingBox(boundingBoxAround(point, radiusM), center, cellSizeM));
}
