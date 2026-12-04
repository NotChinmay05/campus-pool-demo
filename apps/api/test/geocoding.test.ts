import { describe, expect, it } from 'vitest';
import { AppError } from '../src/errors.js';
import { NominatimGeocodingProvider } from '../src/providers/geocoding.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

interface Harness {
  provider: NominatimGeocodingProvider;
  startTimes: number[];
  userAgents: string[];
  urls: string[];
  sleeps: number[];
  advance: (ms: number) => void;
}

function makeHarness(
  handler: (url: string) => Response | Promise<Response>,
): Harness {
  let now = 0;
  const startTimes: number[] = [];
  const userAgents: string[] = [];
  const urls: string[] = [];
  const sleeps: number[] = [];

  const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    startTimes.push(now);
    urls.push(String(input));
    const headers = new Headers(init?.headers);
    userAgents.push(headers.get('user-agent') ?? '');
    return handler(String(input));
  }) as typeof fetch;

  const provider = new NominatimGeocodingProvider({
    baseUrl: 'https://nominatim.test',
    contactEmail: 'ops@college.edu',
    appUrl: 'http://laptop:3000',
    fetchImpl,
    minIntervalMs: 1_000,
    now: () => now,
    sleep: async (ms) => {
      sleeps.push(ms);
      now += ms;
    },
  });

  return {
    provider,
    startTimes,
    userAgents,
    urls,
    sleeps,
    advance: (ms) => {
      now += ms;
    },
  };
}

describe('NominatimGeocodingProvider', () => {
  it('sends a valid User-Agent and parses forward search results', async () => {
    const harness = makeHarness(() =>
      jsonResponse([
        {
          lat: '12.9416',
          lon: '77.5673',
          display_name: 'Central Library, Main Road, Bengaluru',
          name: 'Central Library',
          type: 'library',
        },
      ]),
    );

    const results = await harness.provider.search('central library', 5);
    expect(results).toEqual([
      {
        name: 'Central Library',
        label: 'Central Library, Main Road, Bengaluru',
        category: 'library',
        lat: 12.9416,
        lng: 77.5673,
      },
    ]);
    expect(harness.userAgents[0]).toContain('ops@college.edu');
    expect(harness.userAgents[0]).toContain('http://laptop:3000');
    expect(harness.urls[0]).toContain('/search?');
    expect(harness.urls[0]).toContain('format=jsonv2');
    expect(harness.urls[0]).toContain('q=central+library');
  });

  it('parses reverse geocoding and treats an error object as no result', async () => {
    const harness = makeHarness((url) =>
      url.includes('/reverse')
        ? jsonResponse({
            lat: '12.9411',
            lon: '77.5668',
            display_name: 'Bull Temple Road, Bengaluru',
            name: 'Bull Temple Road',
            type: 'road',
          })
        : jsonResponse([]),
    );

    await expect(
      harness.provider.reverse({ lat: 12.9411, lng: 77.5668 }),
    ).resolves.toMatchObject({
      name: 'Bull Temple Road',
      label: 'Bull Temple Road, Bengaluru',
      category: 'road',
    });
  });

  it('enforces at least one second between request starts', async () => {
    const harness = makeHarness(() => jsonResponse([]));
    await Promise.all([
      harness.provider.search('first', 3),
      harness.provider.search('second', 3),
      harness.provider.search('third', 3),
    ]);

    expect(harness.startTimes).toHaveLength(3);
    expect(harness.startTimes[1]! - harness.startTimes[0]!).toBeGreaterThanOrEqual(1_000);
    expect(harness.startTimes[2]! - harness.startTimes[1]!).toBeGreaterThanOrEqual(1_000);
    expect(harness.sleeps).toEqual([1_000, 1_000]);
  });

  it('does not hammer Nominatim after an HTTP failure', async () => {
    const harness = makeHarness(() => jsonResponse({ error: 'busy' }, 429));
    await expect(harness.provider.search('cafe', 3)).rejects.toMatchObject({
      statusCode: 503,
      code: 'GEOCODING_UNAVAILABLE',
    });
  });

  it('turns a network failure into a 503 GEOCODING_UNAVAILABLE error', async () => {
    const fetchImpl = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    const provider = new NominatimGeocodingProvider({
      baseUrl: 'https://nominatim.test',
      contactEmail: 'ops@college.edu',
      fetchImpl,
      now: () => 0,
      sleep: async () => undefined,
    });

    try {
      await provider.search('cafe', 3);
      throw new Error('expected search to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ statusCode: 503, code: 'GEOCODING_UNAVAILABLE' });
    }
  });
});
