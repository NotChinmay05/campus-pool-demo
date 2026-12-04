import {
  placeSearchResponseSchema,
  reverseResponseSchema,
  savedPlacesResponseSchema,
  snapResponseSchema,
  routePreviewResponseSchema,
  type LatLngPoint,
  type Place,
  type ReverseResponse,
  type RoutePreviewResponse,
  type SavedPlace,
  type SavedPlaceInput,
  type SnapResponse,
} from '@campus-pool/shared';
import { apiRequest } from './client';

function latLngQuery(point: LatLngPoint): string {
  return `${point.lat.toFixed(6)},${point.lng.toFixed(6)}`;
}

/** Campus places first, then cached Nominatim results (minimum 3 characters). */
export async function searchPlaces(input: {
  q: string;
  near?: LatLngPoint | null;
  limit?: number;
}): Promise<Place[]> {
  const params = [`q=${encodeURIComponent(input.q)}`, `limit=${input.limit ?? 10}`];
  if (input.near) params.push(`near=${encodeURIComponent(latLngQuery(input.near))}`);

  const response = await apiRequest(`/v1/places/search?${params.join('&')}`, {
    schema: placeSearchResponseSchema,
  });
  return response.places;
}

/** Snaps a dropped pin to the nearest road and returns its reverse-geocoded label. */
export function snapPlace(point: LatLngPoint): Promise<SnapResponse> {
  return apiRequest('/v1/places/snap', {
    method: 'POST',
    body: point,
    schema: snapResponseSchema,
  });
}

export function reversePlace(point: LatLngPoint): Promise<ReverseResponse> {
  return apiRequest('/v1/places/reverse', {
    method: 'POST',
    body: point,
    schema: reverseResponseSchema,
  });
}

export async function fetchSavedPlaces(): Promise<SavedPlace[]> {
  const response = await apiRequest('/v1/me/saved-places', {
    schema: savedPlacesResponseSchema,
  });
  return response.savedPlaces;
}

/** Replaces the whole list; the server regenerates the ids. */
export async function replaceSavedPlaces(savedPlaces: SavedPlaceInput[]): Promise<SavedPlace[]> {
  const response = await apiRequest('/v1/me/saved-places', {
    method: 'PUT',
    body: { savedPlaces },
    schema: savedPlacesResponseSchema,
  });
  return response.savedPlaces;
}

export function previewRoute(waypoints: LatLngPoint[]): Promise<RoutePreviewResponse> {
  return apiRequest('/v1/routes/preview', {
    method: 'POST',
    body: { waypoints },
    schema: routePreviewResponseSchema,
  });
}
