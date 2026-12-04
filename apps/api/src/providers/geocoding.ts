import type { LatLng } from '@campus-pool/shared';
import { shortPlaceName } from '@campus-pool/shared';
import { AppError } from '../errors.js';

/** A place returned by the geocoder (forward search or reverse lookup). */
export interface GeocodedPlace {
  name: string;
  label: string;
  category: string | null;
  lat: number;
  lng: number;
}

export interface GeocodingProvider {
  search(query: string, limit: number): Promise<GeocodedPlace[]>;
  reverse(point: LatLng): Promise<GeocodedPlace | null>;
}

export interface NominatimGeocodingProviderOptions {
  baseUrl: string;
  /** Nominatim's usage policy requires a way to contact the operator. */
  contactEmail: string;
  appName?: string;
  appUrl?: string;
  /** Nominatim allows at most one request per second. */
  minIntervalMs?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** Injectable clock/sleep keep the queue deterministic in tests. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_MIN_INTERVAL_MS = 1_000;
const DEFAULT_TIMEOUT_MS = 8_000;

interface NominatimSearchItem {
  lat?: string;
  lon?: string;
  display_name?: string;
  name?: string;
  type?: string;
  class?: string;
}

interface NominatimReverseItem extends NominatimSearchItem {
  error?: string;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toNumber(value: string | undefined): number | null {
  if (value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toGeocodedPlace(item: NominatimSearchItem): GeocodedPlace | null {
  const lat = toNumber(item.lat);
  const lng = toNumber(item.lon);
  const label = item.display_name?.trim() ?? '';
  if (lat === null || lng === null || label.length === 0) return null;
  const name = item.name?.trim() || shortPlaceName(label);
  return {
    name,
    label,
    category: item.type?.trim() || item.class?.trim() || null,
    lat,
    lng,
  };
}

/**
 * Nominatim adapter (APP.md 3.3 / 6.1). All requests share one queue so the
 * public instance never receives more than one request per second, and every
 * request identifies the application and a contact address.
 */
export class NominatimGeocodingProvider implements GeocodingProvider {
  private readonly baseUrl: string;
  private readonly contactEmail: string;
  private readonly appName: string;
  private readonly appUrl: string | undefined;
  private readonly minIntervalMs: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private lastStartedAt = Number.NEGATIVE_INFINITY;
  private tail: Promise<void> = Promise.resolve();

  constructor(options: NominatimGeocodingProviderOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.contactEmail = options.contactEmail;
    this.appName = options.appName ?? 'CampusPool/0.1';
    this.appUrl = options.appUrl?.replace(/\/+$/, '');
    this.minIntervalMs = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? defaultSleep;
  }

  private userAgent(): string {
    const url = this.appUrl ? `${this.appUrl}; ` : '';
    return `${this.appName} (${url}${this.contactEmail})`;
  }

  /** Serialises requests and enforces the minimum gap between request starts. */
  private schedule<T>(work: () => Promise<T>): Promise<T> {
    const run = this.tail.then(async () => {
      const waitMs = this.lastStartedAt + this.minIntervalMs - this.now();
      if (waitMs > 0) await this.sleep(waitMs);
      this.lastStartedAt = this.now();
      return work();
    });
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async getJson<T>(path: string): Promise<T> {
    return this.schedule(async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
          signal: controller.signal,
          headers: {
            accept: 'application/json',
            'user-agent': this.userAgent(),
          },
        });
        if (!response.ok) {
          throw new AppError(
            503,
            'GEOCODING_UNAVAILABLE',
            'Place search is temporarily unavailable. Try again shortly.',
          );
        }
        return (await response.json()) as T;
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError(
          503,
          'GEOCODING_UNAVAILABLE',
          'Place search is temporarily unavailable. Try again shortly.',
        );
      } finally {
        clearTimeout(timer);
      }
    });
  }

  async search(query: string, limit: number): Promise<GeocodedPlace[]> {
    const params = new URLSearchParams({
      format: 'jsonv2',
      q: query,
      limit: String(limit),
      addressdetails: '1',
      'accept-language': 'en',
      dedupe: '1',
    });
    const items = await this.getJson<NominatimSearchItem[]>(`/search?${params.toString()}`);
    if (!Array.isArray(items)) {
      throw new AppError(502, 'GEOCODING_BAD_RESPONSE', 'Place search returned an invalid answer.');
    }
    return items
      .map((item) => toGeocodedPlace(item))
      .filter((place): place is GeocodedPlace => place !== null);
  }

  async reverse(point: LatLng): Promise<GeocodedPlace | null> {
    const params = new URLSearchParams({
      format: 'jsonv2',
      lat: String(point.lat),
      lon: String(point.lng),
      zoom: '18',
      addressdetails: '1',
      'accept-language': 'en',
    });
    const item = await this.getJson<NominatimReverseItem>(`/reverse?${params.toString()}`);
    if (!item || item.error || typeof item !== 'object') return null;
    return toGeocodedPlace(item);
  }
}
