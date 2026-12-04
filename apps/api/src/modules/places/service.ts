import {
  formatLatLng,
  haversineDistanceM,
  shortPlaceName,
  type LatLngPoint,
  type Place,
  type ReverseResponse,
  type SavedPlace,
  type SavedPlaceInput,
  type SnapResponse,
} from '@campus-pool/shared';
import { AppError } from '../../errors.js';
import type { GeocodedPlace, GeocodingProvider } from '../../providers/geocoding.js';
import type { RoutingProvider } from '../../providers/routing.js';
import type {
  NewPlaceRecord,
  PlaceRecord,
  PlacesStore,
  SavedPlaceRecord,
} from './types.js';

export interface PlacesServiceOptions {
  store: PlacesStore;
  geocoding: GeocodingProvider;
  routing: RoutingProvider;
  /** Cached Nominatim answers older than this are refreshed. */
  cacheTtlSeconds?: number;
  clock?: () => Date;
  log?: (message: string) => void;
}

const DEFAULT_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;
const PICKUP_CANDIDATE_LIMIT = 50;

function normalizeQuery(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, ' ');
}

function reverseKey(point: LatLngPoint): string {
  // ~11 m at 4 decimal places: close taps share one reverse-geocode result.
  return `reverse:${point.lat.toFixed(4)},${point.lng.toFixed(4)}`;
}

/**
 * Place search, road snapping, reverse geocoding and saved places (APP.md
 * Sections 3.3, 5, 10). Seeded campus places are answered without touching
 * Nominatim; external answers are cached in the places table.
 */
export class PlacesService {
  private readonly store: PlacesStore;
  private readonly geocoding: GeocodingProvider;
  private readonly routing: RoutingProvider;
  private readonly cacheTtlSeconds: number;
  private readonly clock: () => Date;
  private readonly log: (message: string) => void;

  constructor(options: PlacesServiceOptions) {
    this.store = options.store;
    this.geocoding = options.geocoding;
    this.routing = options.routing;
    this.cacheTtlSeconds = options.cacheTtlSeconds ?? DEFAULT_CACHE_TTL_SECONDS;
    this.clock = options.clock ?? (() => new Date());
    this.log = options.log ?? ((message) => console.log(message));
  }

  private isFresh(createdAt: Date): boolean {
    return this.clock().getTime() - createdAt.getTime() < this.cacheTtlSeconds * 1_000;
  }

  private toPlace(record: PlaceRecord, near: LatLngPoint | null): Place {
    return {
      id: record.id,
      name: record.name,
      category: record.category,
      lat: record.lat,
      lng: record.lng,
      source: record.source,
      distanceM: near
        ? haversineDistanceM(near, { lat: record.lat, lng: record.lng })
        : null,
    };
  }

  private decorated(records: PlaceRecord[], near: LatLngPoint | null): Place[] {
    const places = records.map((record) => this.toPlace(record, near));
    if (near) {
      places.sort((a, b) => (a.distanceM ?? 0) - (b.distanceM ?? 0));
    }
    return places;
  }

  async search(query: string, near: LatLngPoint | null, limit: number): Promise<Place[]> {
    const normalized = normalizeQuery(query);

    // Campus places are searched first and need no external call.
    const campus = await this.store.findCampusPlaces(normalized, limit);
    if (campus.length > 0) {
      return this.decorated(campus, near);
    }

    const queryKey = `search:${normalized}`;
    const cached = await this.store.findCachedSearch(queryKey, limit);
    const fresh = cached.filter((record) => this.isFresh(record.createdAt));
    if (fresh.length > 0) {
      return this.decorated(fresh, near);
    }

    const geocoded = await this.geocoding.search(normalized, limit);
    if (geocoded.length === 0) return [];

    const stored = await this.store.replaceCachedSearch(
      queryKey,
      geocoded.map((place) => this.toNewPlace(place, queryKey)),
    );
    return this.decorated(stored, near);
  }

  async reverse(point: LatLngPoint): Promise<ReverseResponse | null> {
    const key = reverseKey(point);
    const cached = await this.store.findCachedReverse(key);
    if (cached) {
      return {
        lat: cached.lat,
        lng: cached.lng,
        label: cached.name,
        name: shortPlaceName(cached.name),
        category: cached.category,
      };
    }

    const result = await this.geocoding.reverse(point);
    if (!result) return null;

    try {
      await this.store.insertCachedReverse(key, {
        name: result.label,
        category: result.category,
        lat: result.lat,
        lng: result.lng,
        queryKey: key,
      });
    } catch (error) {
      // A cache write failure must not lose a valid geocoder answer.
      this.log(
        `[places] could not cache reverse result: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    return {
      lat: result.lat,
      lng: result.lng,
      label: result.label,
      name: result.name || shortPlaceName(result.label),
      category: result.category,
    };
  }

  /** Snaps a dropped pin to the nearest road and attaches a readable label. */
  async snap(point: LatLngPoint): Promise<SnapResponse> {
    const nearest = await this.routing.nearest(point);
    if (!nearest) {
      throw new AppError(422, 'NO_ROAD_NEARBY', 'There is no road near this point.');
    }

    let label = formatLatLng(nearest.point);
    let name: string | null = nearest.name;

    try {
      const reverse = await this.reverse(nearest.point);
      if (reverse) {
        label = reverse.label;
        name = reverse.name ?? nearest.name;
      }
    } catch (error) {
      // Snapping stays useful even when the public geocoder is unavailable.
      if (!(error instanceof AppError)) throw error;
      this.log(
        `[places] reverse label unavailable for snapped pin: ${error.message} (${error.code})`,
      );
    }

    return {
      original: point,
      snapped: nearest.point,
      distanceM: nearest.distanceM,
      label,
      name,
    };
  }

  async pickupSuggestions(
    userId: string,
    near: LatLngPoint | null,
    limit: number,
  ): Promise<Place[]> {
    const [campus, saved] = await Promise.all([
      this.store.listCampusPlaces(PICKUP_CANDIDATE_LIMIT),
      this.store.listSavedPlaces(userId),
    ]);

    const candidates: Place[] = [
      ...campus.map((record) => this.toPlace(record, near)),
      ...saved.map((record) => this.savedToPlace(record, near)),
    ];

    const deduped = dedupePlaces(candidates);
    if (near) {
      deduped.sort((a, b) => (a.distanceM ?? 0) - (b.distanceM ?? 0));
    }
    return deduped.slice(0, limit);
  }

  async listSavedPlaces(userId: string): Promise<SavedPlace[]> {
    const rows = await this.store.listSavedPlaces(userId);
    return rows.map((row) => this.toSavedPlace(row));
  }

  async replaceSavedPlaces(
    userId: string,
    places: SavedPlaceInput[],
  ): Promise<SavedPlace[]> {
    const rows = await this.store.replaceSavedPlaces(
      userId,
      places.map((place) => ({ label: place.label, lat: place.lat, lng: place.lng })),
    );
    return rows.map((row) => this.toSavedPlace(row));
  }

  private toSavedPlace(record: SavedPlaceRecord): SavedPlace {
    return {
      id: record.id,
      label: record.label,
      lat: record.lat,
      lng: record.lng,
    };
  }

  /** Saved places behave like a place result when suggesting pickups. */
  private savedToPlace(record: SavedPlaceRecord, near: LatLngPoint | null): Place {
    return {
      id: record.id,
      name: record.label,
      category: null,
      lat: record.lat,
      lng: record.lng,
      source: 'SAVED',
      distanceM: near
        ? haversineDistanceM(near, { lat: record.lat, lng: record.lng })
        : null,
    };
  }

  private toNewPlace(place: GeocodedPlace, queryKey: string): NewPlaceRecord {
    return {
      name: place.name,
      category: place.category,
      lat: place.lat,
      lng: place.lng,
      queryKey,
    };
  }
}

function dedupePlaces(places: Place[]): Place[] {
  const seen = new Set<string>();
  return places.filter((place) => {
    const key = `${place.name.trim().toLowerCase()}|${place.lat.toFixed(4)}|${place.lng.toFixed(4)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
