import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import type { AuthSession, LatLng } from '@campus-pool/shared';
import { authSessionSchema } from '@campus-pool/shared';
import { AuthService } from '../src/auth/service.js';
import type { EmailOtpMessage, Mailer } from '../src/auth/types.js';
import { buildApp } from '../src/app.js';
import { AppError } from '../src/errors.js';
import { PlacesService } from '../src/modules/places/service.js';
import type { GeocodedPlace, GeocodingProvider } from '../src/providers/geocoding.js';
import type { NearestRoad, RouteResult, RoutingProvider } from '../src/providers/routing.js';
import { MemoryAuthStore } from './support/memory-store.js';
import { MemoryPlacesStore } from './support/memory-places-store.js';

const apps: FastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

class FakeGeocoding implements GeocodingProvider {
  readonly searchCalls: string[] = [];
  searchResults: GeocodedPlace[] = [];
  reverseResult: GeocodedPlace | null = null;

  async search(query: string): Promise<GeocodedPlace[]> {
    this.searchCalls.push(query);
    return this.searchResults;
  }

  async reverse(): Promise<GeocodedPlace | null> {
    return this.reverseResult;
  }
}

class FakeRouting implements RoutingProvider {
  readonly routeCalls: LatLng[][] = [];
  nearestResult: NearestRoad | null = {
    point: { lat: 12.9411, lng: 77.5668 },
    distanceM: 7,
    name: 'Bull Temple Road',
  };
  nearestError: Error | null = null;
  routeError: Error | null = null;

  async route(waypoints: LatLng[]): Promise<RouteResult> {
    this.routeCalls.push(waypoints);
    if (this.routeError) throw this.routeError;
    return {
      geometry: [
        waypoints[0] ?? { lat: 0, lng: 0 },
        { lat: 12.945, lng: 77.57 },
        waypoints[1] ?? { lat: 0, lng: 0 },
      ],
      distanceM: 1234.56,
      durationS: 300.4,
    };
  }

  async nearest(): Promise<NearestRoad | null> {
    if (this.nearestError) throw this.nearestError;
    return this.nearestResult;
  }

  async walkDistance(): Promise<number | null> {
    return null;
  }
}

interface TestContext {
  app: FastifyInstance;
  store: MemoryPlacesStore;
  geocoding: FakeGeocoding;
  routing: FakeRouting;
  session: AuthSession;
}

async function makeApp(): Promise<TestContext> {
  const authStore = new MemoryAuthStore();
  const store = new MemoryPlacesStore();
  const geocoding = new FakeGeocoding();
  const routing = new FakeRouting();
  const mailer: Mailer = {
    async sendEmailOtp(_message: EmailOtpMessage) {
      return {};
    },
  };
  const authService = new AuthService({
    store: authStore,
    mailer,
    config: {
      allowedEmailDomains: ['college.edu'],
      hashingSecret: 'test-hashing-secret-at-least-32-chars',
      refreshHashingSecret: 'test-refresh-secret-at-least-32-chars',
      devOtpEcho: true,
      emailOtpTtlSeconds: 600,
      phoneOtpTtlSeconds: 600,
      maxOtpAttempts: 5,
      resendCooldownSeconds: 30,
      maxOtpPerHour: 5,
      refreshTtlSeconds: 3_600,
    },
    log: () => undefined,
  });
  const placesService = new PlacesService({
    store,
    geocoding,
    routing,
    log: () => undefined,
  });
  const app = await buildApp({
    checkDatabase: async () => true,
    checkRouting: async () => true,
    corsOrigins: ['http://localhost:5173'],
    auth: {
      service: authService,
      accessSecret: 'test-access-secret-at-least-32-characters',
      accessTokenTtlSeconds: 900,
      otpRateLimitMax: 100,
      adminLoginRateLimitMax: 100,
    },
    places: { service: placesService },
    routingPreview: { provider: routing },
  });
  apps.push(app);

  const otp = await app.inject({
    method: 'POST',
    url: '/v1/auth/email/otp',
    payload: { email: 'student@college.edu' },
  });
  const verify = await app.inject({
    method: 'POST',
    url: '/v1/auth/email/verify',
    payload: { email: 'student@college.edu', code: otp.json().devCode },
  });
  const session = authSessionSchema.parse(verify.json());

  return { app, store, geocoding, routing, session };
}

function bearer(session: AuthSession): Record<string, string> {
  return { authorization: `Bearer ${session.accessToken}` };
}

describe('place endpoints', () => {
  it('requires a signed-in user and a query of at least 3 characters', async () => {
    const { app, session } = await makeApp();

    expect((await app.inject({ method: 'GET', url: '/v1/places/search?q=lib' })).statusCode).toBe(
      401,
    );

    const short = await app.inject({
      method: 'GET',
      url: '/v1/places/search?q=li',
      headers: bearer(session),
    });
    expect(short.statusCode).toBe(400);
    expect(short.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('returns seeded campus places first', async () => {
    const { app, store, geocoding, session } = await makeApp();
    store.addCampusPlace({
      name: 'Central Library',
      category: 'library',
      lat: 12.9416,
      lng: 77.5673,
    });

    const response = await app.inject({
      method: 'GET',
      url: '/v1/places/search?q=library&near=12.9410,77.5660',
      headers: bearer(session),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { places: Array<Record<string, unknown>> };
    expect(body.places).toHaveLength(1);
    expect(body.places[0]).toMatchObject({ name: 'Central Library', source: 'SEED' });
    expect(typeof body.places[0]?.distanceM).toBe('number');
    expect(geocoding.searchCalls).toEqual([]);
  });

  it('uses and caches Nominatim results for landmarks', async () => {
    const { app, geocoding, session } = await makeApp();
    geocoding.searchResults = [
      {
        name: 'Bull Temple',
        label: 'Bull Temple, Bengaluru',
        category: 'temple',
        lat: 12.9425,
        lng: 77.5672,
      },
    ];

    const first = await app.inject({
      method: 'GET',
      url: '/v1/places/search?q=bull%20temple',
      headers: bearer(session),
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().places[0]).toMatchObject({
      name: 'Bull Temple',
      source: 'GEOCODE_CACHE',
    });

    const second = await app.inject({
      method: 'GET',
      url: '/v1/places/search?q=bull%20temple',
      headers: bearer(session),
    });
    expect(second.statusCode).toBe(200);
    expect(geocoding.searchCalls).toHaveLength(1);
  });

  it('snaps a point and returns a label, and reports routing failures', async () => {
    const { app, geocoding, routing, session } = await makeApp();
    geocoding.reverseResult = {
      name: 'Bull Temple Road',
      label: 'Bull Temple Road, Bengaluru',
      category: 'road',
      lat: 12.9411,
      lng: 77.5668,
    };

    const snapped = await app.inject({
      method: 'POST',
      url: '/v1/places/snap',
      headers: bearer(session),
      payload: { lat: 12.9412, lng: 77.5669 },
    });
    expect(snapped.statusCode).toBe(200);
    expect(snapped.json()).toMatchObject({
      snapped: { lat: 12.9411, lng: 77.5668 },
      label: 'Bull Temple Road, Bengaluru',
      distanceM: 7,
    });

    routing.nearestResult = null;
    const noRoad = await app.inject({
      method: 'POST',
      url: '/v1/places/snap',
      headers: bearer(session),
      payload: { lat: 0, lng: 0 },
    });
    expect(noRoad.statusCode).toBe(422);
    expect(noRoad.json().error.code).toBe('NO_ROAD_NEARBY');

    routing.nearestError = new AppError(503, 'ROUTING_UNAVAILABLE', 'down');
    const down = await app.inject({
      method: 'POST',
      url: '/v1/places/snap',
      headers: bearer(session),
      payload: { lat: 12.9, lng: 77.5 },
    });
    expect(down.statusCode).toBe(503);
    expect(down.json().error.code).toBe('ROUTING_UNAVAILABLE');
  });

  it('reverse-geocodes a point and returns 404 when there is no address', async () => {
    const { app, geocoding, session } = await makeApp();
    geocoding.reverseResult = {
      name: 'Canteen',
      label: 'Canteen, Campus Road',
      category: 'food',
      lat: 12.9409,
      lng: 77.568,
    };
    const found = await app.inject({
      method: 'POST',
      url: '/v1/places/reverse',
      headers: bearer(session),
      payload: { lat: 12.9409, lng: 77.568 },
    });
    expect(found.statusCode).toBe(200);
    expect(found.json()).toMatchObject({ label: 'Canteen, Campus Road', name: 'Canteen' });

    geocoding.reverseResult = null;
    const missing = await app.inject({
      method: 'POST',
      url: '/v1/places/reverse',
      headers: bearer(session),
      payload: { lat: 0, lng: 0 },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe('PLACE_NOT_FOUND');
  });

  it('suggests nearby pickup places including saved places', async () => {
    const { app, store, session } = await makeApp();
    store.addCampusPlace({ name: 'Far Gate', category: 'gate', lat: 12.95, lng: 77.58 });
    store.addCampusPlace({ name: 'Near Gate', category: 'gate', lat: 12.9411, lng: 77.5668 });
    await app.inject({
      method: 'PUT',
      url: '/v1/me/saved-places',
      headers: bearer(session),
      payload: { savedPlaces: [{ label: 'Hostel', lat: 12.9415, lng: 77.567 }] },
    });

    const response = await app.inject({
      method: 'GET',
      url: '/v1/places/pickup-suggestions?near=12.9411,77.5668',
      headers: bearer(session),
    });
    expect(response.statusCode).toBe(200);
    const names = (response.json().places as Array<{ name: string }>).map((place) => place.name);
    expect(names).toEqual(['Near Gate', 'Hostel', 'Far Gate']);
  });
});

describe('saved-place endpoints', () => {
  it('replaces the signed-in user saved places and validates the limit', async () => {
    const { app, session } = await makeApp();

    const empty = await app.inject({
      method: 'GET',
      url: '/v1/me/saved-places',
      headers: bearer(session),
    });
    expect(empty.statusCode).toBe(200);
    expect(empty.json().savedPlaces).toEqual([]);

    const put = await app.inject({
      method: 'PUT',
      url: '/v1/me/saved-places',
      headers: bearer(session),
      payload: {
        savedPlaces: [
          { label: 'Central Library', lat: 12.9416, lng: 77.5673 },
          { label: 'Canteen', lat: 12.9409, lng: 77.568 },
        ],
      },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json().savedPlaces).toHaveLength(2);

    const replaced = await app.inject({
      method: 'PUT',
      url: '/v1/me/saved-places',
      headers: bearer(session),
      payload: { savedPlaces: [{ label: 'Main Gate', lat: 12.9408, lng: 77.5662 }] },
    });
    expect(replaced.statusCode).toBe(200);
    expect(replaced.json().savedPlaces).toHaveLength(1);
    expect(replaced.json().savedPlaces[0].label).toBe('Main Gate');

    const tooMany = await app.inject({
      method: 'PUT',
      url: '/v1/me/saved-places',
      headers: bearer(session),
      payload: {
        savedPlaces: Array.from({ length: 11 }, (_value, index) => ({
          label: `Place ${index}`,
          lat: 12.9,
          lng: 77.5,
        })),
      },
    });
    expect(tooMany.statusCode).toBe(400);
  });
});

describe('route preview endpoint', () => {
  it('returns a real route shape and rounds distance/duration', async () => {
    const { app, routing, session } = await makeApp();
    const response = await app.inject({
      method: 'POST',
      url: '/v1/routes/preview',
      headers: bearer(session),
      payload: {
        waypoints: [
          { lat: 12.941, lng: 77.566 },
          { lat: 12.945, lng: 77.57 },
        ],
      },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      geometry: unknown[];
      distanceM: number;
      durationS: number;
    };
    expect(body.geometry).toHaveLength(3);
    expect(body.distanceM).toBe(1235);
    expect(body.durationS).toBe(300);
    expect(routing.routeCalls).toHaveLength(1);
  });

  it('validates waypoints and maps routing failures to useful statuses', async () => {
    const { app, routing, session } = await makeApp();

    const invalid = await app.inject({
      method: 'POST',
      url: '/v1/routes/preview',
      headers: bearer(session),
      payload: { waypoints: [{ lat: 12.9, lng: 77.5 }] },
    });
    expect(invalid.statusCode).toBe(400);

    routing.routeError = new AppError(422, 'NO_ROUTE', 'Impossible route');
    const noRoute = await app.inject({
      method: 'POST',
      url: '/v1/routes/preview',
      headers: bearer(session),
      payload: {
        waypoints: [
          { lat: 12.9, lng: 77.5 },
          { lat: 12.95, lng: 77.6 },
        ],
      },
    });
    expect(noRoute.statusCode).toBe(422);
    expect(noRoute.json().error.code).toBe('NO_ROUTE');

    routing.routeError = new AppError(503, 'ROUTING_UNAVAILABLE', 'down');
    const down = await app.inject({
      method: 'POST',
      url: '/v1/routes/preview',
      headers: bearer(session),
      payload: {
        waypoints: [
          { lat: 12.9, lng: 77.5 },
          { lat: 12.95, lng: 77.6 },
        ],
      },
    });
    expect(down.statusCode).toBe(503);
    expect(down.json().error.code).toBe('ROUTING_UNAVAILABLE');
  });
});
