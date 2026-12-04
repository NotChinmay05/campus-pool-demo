import { describe, expect, it } from 'vitest';
import { AppError } from '../src/errors.js';
import { OsrmRoutingProvider } from '../src/providers/routing.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function fakeFetch(handler: (url: string) => Response | Promise<Response>): {
  fetchImpl: typeof fetch;
  urls: string[];
} {
  const urls: string[] = [];
  const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
    const url = String(input);
    urls.push(url);
    return handler(url);
  }) as typeof fetch;
  return { fetchImpl, urls };
}

const providerWith = (fetchImpl: typeof fetch, footUrl?: string): OsrmRoutingProvider =>
  new OsrmRoutingProvider({
    baseUrl: 'http://osrm.test',
    ...(footUrl ? { footUrl } : {}),
    fetchImpl,
    timeoutMs: 100,
  });

describe('OsrmRoutingProvider.route', () => {
  it('parses geometry, distance, duration and single-leg annotations', async () => {
    const { fetchImpl, urls } = fakeFetch(() =>
      jsonResponse({
        code: 'Ok',
        routes: [
          {
            distance: 150.5,
            duration: 42.2,
            geometry: {
              coordinates: [
                [77.5, 12.9],
                [77.501, 12.901],
                [77.502, 12.902],
              ],
            },
            legs: [{ annotation: { distance: [70, 80.5], duration: [20, 22.2] } }],
          },
        ],
      }),
    );

    const result = await providerWith(fetchImpl).route([
      { lat: 12.9, lng: 77.5 },
      { lat: 12.902, lng: 77.502 },
    ]);

    expect(result.geometry).toEqual([
      { lat: 12.9, lng: 77.5 },
      { lat: 12.901, lng: 77.501 },
      { lat: 12.902, lng: 77.502 },
    ]);
    expect(result.distanceM).toBe(150.5);
    expect(result.durationS).toBe(42.2);
    expect(result.segmentDistancesM).toEqual([70, 80.5]);
    expect(result.segmentDurationsS).toEqual([20, 22.2]);

    // OSRM coordinate order is longitude,latitude.
    expect(urls[0]).toContain('/route/v1/driving/77.5,12.9;77.502,12.902');
    expect(urls[0]).toContain('overview=full');
    expect(urls[0]).toContain('annotations=distance,duration');
  });

  it('turns OSRM NoRoute into a 422 NO_ROUTE error', async () => {
    const { fetchImpl } = fakeFetch(() =>
      jsonResponse({ code: 'NoRoute', message: 'Impossible route' }),
    );

    await expect(
      providerWith(fetchImpl).route([
        { lat: 12.9, lng: 77.5 },
        { lat: 12.95, lng: 77.6 },
      ]),
    ).rejects.toMatchObject({ statusCode: 422, code: 'NO_ROUTE' });
  });

  it('turns a network failure into a 503 ROUTING_UNAVAILABLE error', async () => {
    const fetchImpl = (async () => {
      throw new Error('connection refused');
    }) as typeof fetch;

    try {
      await providerWith(fetchImpl).route([
        { lat: 12.9, lng: 77.5 },
        { lat: 12.91, lng: 77.51 },
      ]);
      throw new Error('expected route to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ statusCode: 503, code: 'ROUTING_UNAVAILABLE' });
    }
  });

  it('rejects an incomplete route response', async () => {
    const { fetchImpl } = fakeFetch(() => jsonResponse({ code: 'Ok', routes: [] }));
    await expect(
      providerWith(fetchImpl).route([
        { lat: 12.9, lng: 77.5 },
        { lat: 12.91, lng: 77.51 },
      ]),
    ).rejects.toMatchObject({ statusCode: 502, code: 'ROUTING_BAD_RESPONSE' });
  });
});

describe('OsrmRoutingProvider.nearest', () => {
  it('returns the snapped road point and name', async () => {
    const { fetchImpl, urls } = fakeFetch(() =>
      jsonResponse({
        code: 'Ok',
        waypoints: [{ location: [77.5668, 12.9411], distance: 6.7, name: 'Bull Temple Road' }],
      }),
    );

    const result = await providerWith(fetchImpl).nearest({ lat: 12.941083, lng: 77.566749 });
    expect(result).toEqual({
      point: { lat: 12.9411, lng: 77.5668 },
      distanceM: 6.7,
      name: 'Bull Temple Road',
    });
    expect(urls[0]).toContain('/nearest/v1/driving/77.566749,12.941083');
  });

  it('returns null when OSRM has no segment there', async () => {
    const { fetchImpl } = fakeFetch(() => jsonResponse({ code: 'NoSegment' }));
    await expect(
      providerWith(fetchImpl).nearest({ lat: 0, lng: 0 }),
    ).resolves.toBeNull();
  });
});

describe('OsrmRoutingProvider.walkDistance', () => {
  it('returns null when no foot instance is configured', async () => {
    const { fetchImpl } = fakeFetch(() => jsonResponse({ code: 'Ok' }));
    await expect(
      providerWith(fetchImpl).walkDistance({ lat: 1, lng: 2 }, { lat: 3, lng: 4 }),
    ).resolves.toBeNull();
  });

  it('uses the foot profile when configured', async () => {
    const { fetchImpl, urls } = fakeFetch(() =>
      jsonResponse({ code: 'Ok', routes: [{ distance: 180.4 }] }),
    );
    const distance = await providerWith(fetchImpl, 'http://foot.test').walkDistance(
      { lat: 12.9, lng: 77.5 },
      { lat: 12.901, lng: 77.502 },
    );
    expect(distance).toBe(180.4);
    expect(urls[0]).toContain('/route/v1/foot/77.5,12.9;77.502,12.901');
  });
});
