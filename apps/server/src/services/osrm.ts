import { decodePolyline, encodePolyline, haversineM, type LatLng } from '@campus-pool/shared';
import { env } from '../config.js';

export interface RouteResult {
  distanceM: number;
  durationS: number;
  polyline: string;
  coordinates: LatLng[];
  source: 'osrm' | 'fallback';
}

export interface NearestResult {
  snapped: LatLng;
  distanceM: number;
  name?: string;
  source: 'osrm' | 'fallback';
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry<RouteResult>>();
const CACHE_TTL_MS = 5 * 60 * 1000;

function coordString(points: LatLng[]): string {
  return points.map((p) => `${p.lng},${p.lat}`).join(';');
}

function fallbackRoute(points: LatLng[]): RouteResult {
  if (points.length < 2) {
    return { distanceM: 0, durationS: 0, polyline: '', coordinates: points, source: 'fallback' };
  }
  const coordinates: LatLng[] = [];
  let distance = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const leg = haversineM(a, b);
    const steps = Math.max(1, Math.ceil(leg / 100));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      coordinates.push({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t });
    }
    distance += leg;
  }
  coordinates.push(points[points.length - 1]!);
  return {
    distanceM: Math.round(distance),
    durationS: Math.round(distance / 7.5),
    polyline: encodePolyline(coordinates, 6),
    coordinates,
    source: 'fallback',
  };
}

export async function getRoute(profile: 'car' | 'foot', points: LatLng[]): Promise<RouteResult> {
  if (points.length < 2) return fallbackRoute(points);
  const key = `${profile}:${coordString(points)}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const base = profile === 'car' ? env.osrmCarUrl : env.osrmFootUrl;
  const url = `${base}/route/v1/${profile === 'car' ? 'driving' : 'foot'}/${coordString(
    points,
  )}?overview=full&geometries=polyline6&steps=false`;

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(env.osrmTimeoutMs) });
    if (!res.ok) throw new Error(`OSRM ${res.status}`);
    const data = (await res.json()) as {
      code: string;
      routes?: Array<{ distance: number; duration: number; geometry: string }>;
    };
    if (data.code !== 'Ok' || !data.routes?.[0]) throw new Error(`OSRM code ${data.code}`);
    const route = data.routes[0];
    const coordinates = decodePolyline(route.geometry, 6);
    const result: RouteResult = {
      distanceM: Math.round(route.distance),
      durationS: Math.round(route.duration),
      polyline: route.geometry,
      coordinates,
      source: 'osrm',
    };
    cache.set(key, { value: result, expiresAt: Date.now() + CACHE_TTL_MS });
    return result;
  } catch {
    const result = fallbackRoute(points);
    cache.set(key, { value: result, expiresAt: Date.now() + 30_000 });
    return result;
  }
}

export async function nearest(profile: 'car' | 'foot', point: LatLng): Promise<NearestResult> {
  const base = profile === 'car' ? env.osrmCarUrl : env.osrmFootUrl;
  const url = `${base}/nearest/v1/${profile === 'car' ? 'driving' : 'foot'}/${point.lng},${point.lat}?number=1`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(env.osrmTimeoutMs) });
    if (!res.ok) throw new Error(`OSRM ${res.status}`);
    const data = (await res.json()) as {
      code: string;
      waypoints?: Array<{
        distance: number;
        name?: string;
        location: [number, number];
      }>;
    };
    const wp = data.waypoints?.[0];
    if (data.code !== 'Ok' || !wp) throw new Error(`OSRM code ${data.code}`);
    return {
      snapped: { lat: wp.location[1], lng: wp.location[0] },
      distanceM: Math.round(wp.distance),
      name: wp.name,
      source: 'osrm',
    };
  } catch {
    return { snapped: point, distanceM: 0, source: 'fallback' };
  }
}

export async function walkingDistance(from: LatLng, to: LatLng): Promise<number> {
  const route = await getRoute('foot', [from, to]);
  return route.distanceM;
}

export async function exactDetour(input: {
  start: LatLng;
  destination: LatLng;
  pickup: LatLng;
  drop: LatLng;
}): Promise<{ distanceM: number; durationS: number }> {
  const direct = await getRoute('car', [input.start, input.destination]);
  const via = await getRoute('car', [input.start, input.pickup, input.drop, input.destination]);
  return {
    distanceM: Math.max(0, Math.round(via.distanceM - direct.distanceM)),
    durationS: Math.max(0, Math.round(via.durationS - direct.durationS)),
  };
}

export function osrmStatus(): { car: string; foot: string } {
  return { car: env.osrmCarUrl, foot: env.osrmFootUrl };
}
