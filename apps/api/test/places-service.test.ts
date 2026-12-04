import type { LatLng } from '@campus-pool/shared';
import { describe, expect, it } from 'vitest';
import { AppError } from '../src/errors.js';
import { PlacesService } from '../src/modules/places/service.js';
import type { GeocodedPlace, GeocodingProvider } from '../src/providers/geocoding.js';
import type { NearestRoad, RouteResult, RoutingProvider } from '../src/providers/routing.js';
import { MemoryPlacesStore } from './support/memory-places-store.js';

class FakeGeocoding implements GeocodingProvider {
  readonly searchCalls: string[] = [];
  readonly reverseCalls: LatLng[] = [];
  searchResults: GeocodedPlace[] = [];
  reverseResult: GeocodedPlace | null = null;
  searchError: Error | null = null;
  reverseError: Error | null = null;

  async search(query: string, _limit: number): Promise<GeocodedPlace[]> {
    this.searchCalls.push(query);
    if (this.searchError) throw this.searchError;
    return this.searchResults;
  }

  async reverse(point: LatLng): Promise<GeocodedPlace | null> {
    this.reverseCalls.push(point);
    if (this.reverseError) throw this.reverseError;
    return this.reverseResult;
  }
}

class FakeRouting implements RoutingProvider {
  nearestResult: NearestRoad | null = {
    point: { lat: 12.9411, lng: 77.5668 },
    distanceM: 7,
    name: 'Bull Temple Road',
  };
  nearestError: Error | null = null;

  async route(_waypoints: LatLng[]): Promise<RouteResult> {
    throw new Error('not used in places tests');
  }

  async nearest(_point: LatLng): Promise<NearestRoad | null> {
    if (this.nearestError) throw this.nearestError;
    return this.nearestResult;
  }

  async walkDistance(_from: LatLng, _to: LatLng): Promise<number | null> {
    return null;
  }
}

function makeService(options?: { clock?: () => Date }): {
  service: PlacesService;
  store: MemoryPlacesStore;
  geocoding: FakeGeocoding;
  routing: FakeRouting;
} {
  const store = new MemoryPlacesStore();
  const geocoding = new FakeGeocoding();
  const routing = new FakeRouting();
  const service = new PlacesService({
    store,
    geocoding,
    routing,
    ...(options?.clock ? { clock: options.clock } : {}),
    cacheTtlSeconds: 60,
    log: () => undefined,
  });
  return { service, store, geocoding, routing };
}

describe('PlacesService search', () => {
  it('answers campus places first without calling Nominatim', async () => {
    const { service, store, geocoding } = makeService();
    store.addCampusPlace({
      name: 'Central Library',
      category: 'library',
      lat: 12.9416,
      lng: 77.5673,
    });

    const results = await service.search('library', { lat: 12.941, lng: 77.566 }, 10);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      name: 'Central Library',
      source: 'SEED',
    });
    expect(results[0]?.distanceM).toBeGreaterThan(0);
    expect(geocoding.searchCalls).toEqual([]);
  });

  it('caches Nominatim results and reuses them for the same query', async () => {
    const { service, geocoding } = makeService();
    geocoding.searchResults = [
      {
        name: 'Bull Temple',
        label: 'Bull Temple, Bull Temple Road, Bengaluru',
        category: 'temple',
        lat: 12.9425,
        lng: 77.5672,
      },
    ];

    const first = await service.search('bull temple', null, 10);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ name: 'Bull Temple', source: 'GEOCODE_CACHE' });

    const second = await service.search('bull temple', null, 10);
    expect(second).toHaveLength(1);
    expect(second[0]?.id).toBe(first[0]?.id);
    expect(geocoding.searchCalls).toHaveLength(1);
  });

  it('refreshes a stale cached answer', async () => {
    let now = new Date('2026-12-04T10:00:00.000Z');
    const { service, geocoding } = makeService({ clock: () => now });
    geocoding.searchResults = [
      {
        name: 'Old Cafe',
        label: 'Old Cafe, Road 1',
        category: 'cafe',
        lat: 12.94,
        lng: 77.56,
      },
    ];
    await service.search('cafe', null, 10);

    now = new Date(now.getTime() + 61_000);
    geocoding.searchResults = [
      {
        name: 'New Cafe',
        label: 'New Cafe, Road 2',
        category: 'cafe',
        lat: 12.941,
        lng: 77.561,
      },
    ];
    const refreshed = await service.search('cafe', null, 10);
    expect(refreshed[0]?.name).toBe('New Cafe');
    expect(geocoding.searchCalls).toHaveLength(2);
  });

  it('propagates a geocoder outage when there are no campus results', async () => {
    const { service, geocoding } = makeService();
    geocoding.searchError = new AppError(503, 'GEOCODING_UNAVAILABLE', 'busy');
    await expect(service.search('landmark', null, 10)).rejects.toMatchObject({
      statusCode: 503,
      code: 'GEOCODING_UNAVAILABLE',
    });
  });
});

describe('PlacesService reverse and snap', () => {
  it('caches reverse geocoding by rounded location', async () => {
    const { service, geocoding } = makeService();
    geocoding.reverseResult = {
      name: 'Bull Temple Road',
      label: 'Bull Temple Road, Bengaluru',
      category: 'road',
      lat: 12.9411,
      lng: 77.5668,
    };

    const point = { lat: 12.94111, lng: 77.56679 };
    const first = await service.reverse(point);
    const second = await service.reverse(point);
    expect(first).toMatchObject({
      label: 'Bull Temple Road, Bengaluru',
      name: 'Bull Temple Road',
      category: 'road',
    });
    expect(second).toEqual(first);
    expect(geocoding.reverseCalls).toHaveLength(1);
  });

  it('snaps a pin and attaches the reverse-geocoded label', async () => {
    const { service, geocoding } = makeService();
    geocoding.reverseResult = {
      name: 'Bull Temple Road',
      label: 'Bull Temple Road, Bengaluru',
      category: 'road',
      lat: 12.9411,
      lng: 77.5668,
    };

    const result = await service.snap({ lat: 12.9412, lng: 77.5669 });
    expect(result).toEqual({
      original: { lat: 12.9412, lng: 77.5669 },
      snapped: { lat: 12.9411, lng: 77.5668 },
      distanceM: 7,
      label: 'Bull Temple Road, Bengaluru',
      name: 'Bull Temple Road',
    });
  });

  it('falls back to a coordinate label when reverse geocoding is unavailable', async () => {
    const { service, geocoding } = makeService();
    geocoding.reverseError = new AppError(503, 'GEOCODING_UNAVAILABLE', 'busy');

    const result = await service.snap({ lat: 12.9412, lng: 77.5669 });
    expect(result.label).toBe('12.94110, 77.56680');
    expect(result.name).toBe('Bull Temple Road');
  });

  it('rejects a pin with no road nearby', async () => {
    const { service, routing } = makeService();
    routing.nearestResult = null;
    await expect(service.snap({ lat: 0, lng: 0 })).rejects.toMatchObject({
      statusCode: 422,
      code: 'NO_ROAD_NEARBY',
    });
  });
});

describe('PlacesService pickup suggestions and saved places', () => {
  it('sorts campus and saved places by distance from the pickup point', async () => {
    const { service, store } = makeService();
    store.addCampusPlace({ name: 'Far Gate', category: 'gate', lat: 12.95, lng: 77.58 });
    store.addCampusPlace({ name: 'Near Gate', category: 'gate', lat: 12.9411, lng: 77.5668 });
    await service.replaceSavedPlaces('user-1', [
      { label: 'Hostel', lat: 12.9415, lng: 77.567 },
    ]);

    const results = await service.pickupSuggestions(
      'user-1',
      { lat: 12.9411, lng: 77.5668 },
      8,
    );
    expect(results.map((place) => place.name)).toEqual(['Near Gate', 'Hostel', 'Far Gate']);
    expect(results[1]?.source).toBe('SAVED');
  });

  it('replaces saved places for one user only', async () => {
    const { service } = makeService();
    await service.replaceSavedPlaces('user-1', [
      { label: 'Library', lat: 12.9416, lng: 77.5673 },
    ]);
    await service.replaceSavedPlaces('user-2', [
      { label: 'Canteen', lat: 12.9409, lng: 77.568 },
    ]);

    const replaced = await service.replaceSavedPlaces('user-1', [
      { label: 'Main Gate', lat: 12.9408, lng: 77.5662 },
    ]);
    expect(replaced).toHaveLength(1);
    expect(replaced[0]?.label).toBe('Main Gate');
    expect(await service.listSavedPlaces('user-2')).toHaveLength(1);
  });
});
