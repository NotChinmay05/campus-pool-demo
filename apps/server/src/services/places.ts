import { readFileSync } from 'node:fs';
import path from 'node:path';
import { haversineM, type LatLng } from '@campus-pool/shared';
import { env } from '../config.js';
import { nearest } from './osrm.js';
import type { ConfigService } from './configService.js';

interface CampusPlace {
  id: string;
  label: string;
  lat: number;
  lng: number;
  kind: string;
  saved?: boolean;
}

interface PickupPoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
  kind: string;
}

interface CampusData {
  campus: { name: string; lat: number; lng: number; radius_m: number };
  places: CampusPlace[];
  pickup_points: PickupPoint[];
}

function loadCampusData(): CampusData {
  try {
    const raw = readFileSync(path.join(env.dataDir, 'campus-places.json'), 'utf8');
    return JSON.parse(raw) as CampusData;
  } catch {
    return {
      campus: { name: env.collegeName, lat: env.campusLat, lng: env.campusLng, radius_m: env.campusRadiusM },
      places: [
        { id: 'campus_main_gate', label: 'Campus Main Gate', lat: env.campusLat, lng: env.campusLng, kind: 'gate', saved: true },
      ],
      pickup_points: [
        { id: 'pp_main_gate', name: 'Main Gate Pickup Bay', lat: env.campusLat, lng: env.campusLng, kind: 'gate' },
      ],
    };
  }
}

export const campusData = loadCampusData();

const cache = new Map<string, { value: unknown; expiresAt: number }>();
let lastNominatimMs = 0;

async function throttleNominatim(): Promise<void> {
  const waitMs = Math.max(0, 1100 - (Date.now() - lastNominatimMs));
  if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
  lastNominatimMs = Date.now();
}

export interface SearchResult {
  place_id: string;
  label: string;
  lat: number;
  lng: number;
  kind?: string;
  source: 'campus' | 'nominatim';
}

export async function searchPlaces(query: string, near?: string, limit = 8): Promise<SearchResult[]> {
  const q = query.trim().toLowerCase();
  const local = campusData.places
    .filter((p) => p.label.toLowerCase().includes(q) || p.kind.toLowerCase().includes(q))
    .map((p) => ({
      place_id: p.id,
      label: p.label,
      lat: p.lat,
      lng: p.lng,
      kind: p.kind,
      source: 'campus' as const,
    }));
  if (local.length >= limit) return local.slice(0, limit);
  if (!env.nominatimEnabled || q.length < 3) return local.slice(0, limit);

  const key = `search:${q}:${near ?? ''}:${limit}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    const remote = cached.value as SearchResult[];
    return [...local, ...remote].slice(0, limit);
  }

  try {
    await throttleNominatim();
    const params = new URLSearchParams({
      q: query,
      format: 'jsonv2',
      limit: String(Math.max(1, limit - local.length)),
      addressdetails: '0',
    });
    if (near) {
      const [lat, lng] = near.split(',').map(Number);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        const d = 0.15;
        params.set('viewbox', `${lng - d},${lat + d},${lng + d},${lat - d}`);
        params.set('bounded', '0');
      }
    }
    const res = await fetch(`${env.nominatimUrl}/search?${params.toString()}`, {
      headers: { 'User-Agent': env.nominatimUserAgent },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`Nominatim ${res.status}`);
    const data = (await res.json()) as Array<{ place_id: number; display_name: string; lat: string; lon: string; type?: string }>;
    const remote: SearchResult[] = data.map((item) => ({
      place_id: `osm_${item.place_id}`,
      label: item.display_name,
      lat: Number(item.lat),
      lng: Number(item.lon),
      kind: item.type,
      source: 'nominatim' as const,
    }));
    cache.set(key, { value: remote, expiresAt: Date.now() + 10 * 60 * 1000 });
    return [...local, ...remote].slice(0, limit);
  } catch {
    return local.slice(0, limit);
  }
}

export async function reverseGeocode(point: LatLng): Promise<{ label: string; lat: number; lng: number; source: string }> {
  let closest: CampusPlace | null = null;
  let closestDist = Number.POSITIVE_INFINITY;
  for (const p of campusData.places) {
    const d = haversineM(point, { lat: p.lat, lng: p.lng });
    if (d < closestDist) {
      closest = p;
      closestDist = d;
    }
  }
  if (closest && closestDist <= 120) {
    return { label: closest.label, lat: point.lat, lng: point.lng, source: 'campus' };
  }

  const key = `reverse:${point.lat.toFixed(4)}:${point.lng.toFixed(4)}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value as { label: string; lat: number; lng: number; source: string };
  }

  try {
    await throttleNominatim();
    const params = new URLSearchParams({ lat: String(point.lat), lon: String(point.lng), format: 'jsonv2' });
    const res = await fetch(`${env.nominatimUrl}/reverse?${params.toString()}`, {
      headers: { 'User-Agent': env.nominatimUserAgent },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`Nominatim ${res.status}`);
    const data = (await res.json()) as { display_name?: string };
    const value = {
      label: data.display_name ?? `${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`,
      lat: point.lat,
      lng: point.lng,
      source: 'nominatim',
    };
    cache.set(key, { value, expiresAt: Date.now() + 60 * 60 * 1000 });
    return value;
  } catch {
    return {
      label: `${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`,
      lat: point.lat,
      lng: point.lng,
      source: 'coordinates',
    };
  }
}

export async function snapPoint(
  point: LatLng,
  profile: 'car' | 'foot',
): Promise<{
  snapped: LatLng;
  distance_m: number;
  suggested_pickup_points: Array<{ id: string; name: string; lat: number; lng: number; distance_m: number }>;
}> {
  const snap = await nearest(profile, point);
  const suggested = pickupPointsNear(snap.snapped, 800).slice(0, 3);
  return { snapped: snap.snapped, distance_m: snap.distanceM, suggested_pickup_points: suggested };
}

export function pickupPointsNear(point: LatLng, radiusM = 1500) {
  return campusData.pickup_points
    .map((p) => ({
      id: p.id,
      name: p.name,
      lat: p.lat,
      lng: p.lng,
      kind: p.kind,
      distance_m: Math.round(haversineM(point, { lat: p.lat, lng: p.lng })),
    }))
    .filter((p) => p.distance_m <= radiusM)
    .sort((a, b) => a.distance_m - b.distance_m);
}

export async function validateServiceArea(
  points: LatLng[],
  configService: ConfigService,
): Promise<{ valid: boolean; message?: string; mode: 'campus_anchored' | 'open_city'; checked: Array<{ lat: number; lng: number; valid: boolean; distance_to_campus_m: number }> }> {
  const service = await configService.getService();
  const campus = { lat: service.campusLat, lng: service.campusLng };
  const checked = points.map((p) => {
    const distance = haversineM(p, campus);
    const centerValid = service.campusAnchored
      ? distance <= service.campusRadiusM
      : distance <= service.cityRadiusM;
    return { lat: p.lat, lng: p.lng, valid: centerValid, distance_to_campus_m: Math.round(distance) };
  });
  const mode = service.campusAnchored ? 'campus_anchored' : 'open_city';
  if (service.campusAnchored) {
    const anyInside = checked.some((c) => c.valid);
    return {
      valid: anyInside,
      message: anyInside
        ? undefined
        : `At least one point must be within ${(service.campusRadiusM / 1000).toFixed(0)} km of campus`,
      mode,
      checked,
    };
  }
  return {
    valid: checked.every((c) => c.valid),
    message: checked.every((c) => c.valid) ? undefined : 'All points must be inside the city service area',
    mode,
    checked,
  };
}
