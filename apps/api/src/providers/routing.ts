import type { LatLng } from '@campus-pool/shared';
import { AppError } from '../errors.js';

/** Result of a road route through one or more waypoints. */
export interface RouteResult {
  geometry: LatLng[];
  distanceM: number;
  durationS: number;
  /**
   * Per-geometry-segment road distance/duration from OSRM annotations. Present
   * for a single-leg route (two waypoints), which is what offer creation uses.
   */
  segmentDistancesM?: number[];
  segmentDurationsS?: number[];
}

export interface NearestRoad {
  point: LatLng;
  distanceM: number;
  name: string | null;
}

/**
 * Routing adapter from APP.md 7.1. Keeping this an interface lets the matching
 * core and API tests use a fake provider, and lets the engine swap OSRM later.
 */
export interface RoutingProvider {
  /** Full road route with geometry and distance/duration annotations. */
  route(waypoints: LatLng[]): Promise<RouteResult>;
  /** Nearest road point, or null when the engine has no road segment there. */
  nearest(point: LatLng): Promise<NearestRoad | null>;
  /**
   * Walking distance between two points. Returns null when no foot instance is
   * configured (callers then use a labelled haversine estimate).
   */
  walkDistance(from: LatLng, to: LatLng): Promise<number | null>;
}

export interface OsrmRoutingProviderOptions {
  baseUrl: string;
  /** Optional OSRM instance loaded with the foot profile. */
  footUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 5_000;

interface OsrmResponse {
  code?: string;
  message?: string;
  routes?: Array<{
    distance?: number;
    duration?: number;
    geometry?: { coordinates?: Array<[number, number]> };
    legs?: Array<{
      annotation?: { distance?: number[]; duration?: number[] };
    }>;
  }>;
  waypoints?: Array<{
    location?: [number, number];
    distance?: number;
    name?: string;
  }>;
}

function truncate(message: string | undefined): string {
  const text = message?.trim();
  return text ? text.slice(0, 200) : 'Routing engine returned an error.';
}

export class OsrmRoutingProvider implements RoutingProvider {
  private readonly baseUrl: string;
  private readonly footUrl: string | undefined;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: OsrmRoutingProviderOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.footUrl = options.footUrl?.replace(/\/+$/, '') || undefined;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async getJson(url: string, unavailableMessage: string): Promise<OsrmResponse> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(url, {
        signal: controller.signal,
        headers: { accept: 'application/json' },
      });
      if (!response.ok) {
        // OSRM uses HTTP 400 for invalid/NoRoute input; treat that as a routing
        // answer rather than an outage so the client gets a useful 422.
        if (response.status >= 400 && response.status < 500) {
          let body: OsrmResponse = {};
          try {
            body = (await response.json()) as OsrmResponse;
          } catch {
            body = {};
          }
          throw new AppError(422, 'NO_ROUTE', truncate(body.message));
        }
        throw new AppError(503, 'ROUTING_UNAVAILABLE', unavailableMessage);
      }
      return (await response.json()) as OsrmResponse;
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(503, 'ROUTING_UNAVAILABLE', unavailableMessage);
    } finally {
      clearTimeout(timer);
    }
  }

  private parseRoute(body: OsrmResponse): RouteResult {
    const code = body.code ?? '';
    if (code !== 'Ok') {
      if (code === 'NoRoute' || code === 'NoTrips' || code === 'NoSegment') {
        throw new AppError(422, 'NO_ROUTE', 'No road route was found between these points.');
      }
      throw new AppError(502, 'ROUTING_BAD_RESPONSE', truncate(body.message));
    }

    const route = body.routes?.[0];
    const coordinates = route?.geometry?.coordinates;
    if (
      !route ||
      !coordinates ||
      coordinates.length < 2 ||
      typeof route.distance !== 'number' ||
      typeof route.duration !== 'number'
    ) {
      throw new AppError(502, 'ROUTING_BAD_RESPONSE', 'Routing engine returned an incomplete route.');
    }

    const geometry: LatLng[] = coordinates.map(([lng, lat]) => ({ lat, lng }));
    if (geometry.some((point) => !Number.isFinite(point.lat) || !Number.isFinite(point.lng))) {
      throw new AppError(502, 'ROUTING_BAD_RESPONSE', 'Routing engine returned invalid geometry.');
    }

    const result: RouteResult = {
      geometry,
      distanceM: route.distance,
      durationS: route.duration,
    };

    // Annotations are per leg. A two-waypoint route has exactly one leg aligned
    // with the full geometry, so densification can use them directly.
    const leg = route.legs?.[0];
    if (route.legs?.length === 1) {
      const distances = leg?.annotation?.distance;
      const durations = leg?.annotation?.duration;
      if (
        distances &&
        durations &&
        distances.length === geometry.length - 1 &&
        durations.length === geometry.length - 1
      ) {
        result.segmentDistancesM = distances;
        result.segmentDurationsS = durations;
      }
    }

    return result;
  }

  async route(waypoints: LatLng[]): Promise<RouteResult> {
    if (waypoints.length < 2) {
      throw new AppError(400, 'INVALID_WAYPOINTS', 'A route needs at least two waypoints.');
    }
    const coords = waypoints.map((point) => `${point.lng},${point.lat}`).join(';');
    const url = `${this.baseUrl}/route/v1/driving/${coords}?overview=full&geometries=geojson&annotations=distance,duration&steps=false`;
    return this.parseRoute(await this.getJson(url, 'The routing engine is unavailable.'));
  }

  async nearest(point: LatLng): Promise<NearestRoad | null> {
    const url = `${this.baseUrl}/nearest/v1/driving/${point.lng},${point.lat}?number=1`;
    const body = await this.getJson(url, 'The routing engine is unavailable.');

    if (body.code === 'NoSegment' || body.code === 'NoTrips') return null;
    if (body.code !== 'Ok') {
      throw new AppError(502, 'ROUTING_BAD_RESPONSE', truncate(body.message));
    }

    const waypoint = body.waypoints?.[0];
    const location = waypoint?.location;
    if (!waypoint || !location || typeof waypoint.distance !== 'number') {
      throw new AppError(502, 'ROUTING_BAD_RESPONSE', 'Routing engine returned no nearest road.');
    }

    return {
      point: { lat: location[1], lng: location[0] },
      distanceM: waypoint.distance,
      name: waypoint.name?.trim() || null,
    };
  }

  async walkDistance(from: LatLng, to: LatLng): Promise<number | null> {
    if (!this.footUrl) return null;

    const url = `${this.footUrl}/route/v1/foot/${from.lng},${from.lat};${to.lng},${to.lat}?overview=false&steps=false`;
    const body = await this.getJson(url, 'The walking routing engine is unavailable.');

    if (body.code === 'NoRoute' || body.code === 'NoTrips' || body.code === 'NoSegment') {
      return null;
    }
    if (body.code !== 'Ok') {
      throw new AppError(502, 'ROUTING_BAD_RESPONSE', truncate(body.message));
    }
    const distance = body.routes?.[0]?.distance;
    if (typeof distance !== 'number') {
      throw new AppError(502, 'ROUTING_BAD_RESPONSE', 'Walking route has no distance.');
    }
    return distance;
  }
}
