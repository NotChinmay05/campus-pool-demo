import { z } from 'zod';

/**
 * Shared place/route contracts. The API validates with these and the mobile app
 * uses the same types, so both ends agree on coordinates and result shapes.
 */

export const latLngSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type LatLngPoint = z.infer<typeof latLngSchema>;

/** `near=lat,lng` query parameter used by place search and pickup suggestions. */
export const latLngQueryParamSchema = z
  .string()
  .trim()
  .min(1)
  .transform((value, ctx) => {
    const parts = value.split(',');
    const latRaw = parts[0] ?? '';
    const lngRaw = parts[1] ?? '';
    const lat = Number(latRaw);
    const lng = Number(lngRaw);
    if (
      parts.length !== 2 ||
      latRaw.trim() === '' ||
      lngRaw.trim() === '' ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'Use near=lat,lng with valid coordinates',
      });
      return z.NEVER;
    }
    return { lat, lng };
  });

export const placeSourceSchema = z.enum(['SEED', 'GEOCODE_CACHE', 'SAVED']);
export type PlaceSource = z.infer<typeof placeSourceSchema>;

export const placeSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  category: z.string().nullable(),
  lat: z.number(),
  lng: z.number(),
  source: placeSourceSchema,
  /** Straight-line distance from the `near` point, when one was supplied. */
  distanceM: z.number().nonnegative().nullable(),
});
export type Place = z.infer<typeof placeSchema>;

export const placeSearchQuerySchema = z.object({
  q: z.string().trim().min(3, 'Type at least 3 characters').max(120),
  near: latLngQueryParamSchema.optional(),
  limit: z.coerce.number().int().min(1).max(20).default(10),
});
export type PlaceSearchQuery = z.infer<typeof placeSearchQuerySchema>;

export const placeSearchResponseSchema = z.object({
  places: z.array(placeSchema),
});
export type PlaceSearchResponse = z.infer<typeof placeSearchResponseSchema>;

export const snapRequestSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type SnapRequest = z.infer<typeof snapRequestSchema>;

export const snapResponseSchema = z.object({
  original: latLngSchema,
  snapped: latLngSchema,
  distanceM: z.number().nonnegative(),
  label: z.string(),
  name: z.string().nullable(),
});
export type SnapResponse = z.infer<typeof snapResponseSchema>;

export const reverseRequestSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type ReverseRequest = z.infer<typeof reverseRequestSchema>;

export const reverseResponseSchema = z.object({
  lat: z.number(),
  lng: z.number(),
  label: z.string(),
  name: z.string().nullable(),
  category: z.string().nullable(),
});
export type ReverseResponse = z.infer<typeof reverseResponseSchema>;

export const pickupSuggestionsQuerySchema = z.object({
  near: latLngQueryParamSchema.optional(),
  limit: z.coerce.number().int().min(1).max(20).default(8),
});
export type PickupSuggestionsQuery = z.infer<typeof pickupSuggestionsQuerySchema>;

export const pickupSuggestionsResponseSchema = z.object({
  places: z.array(placeSchema),
});
export type PickupSuggestionsResponse = z.infer<typeof pickupSuggestionsResponseSchema>;

export const savedPlaceSchema = z.object({
  id: z.string().uuid(),
  label: z.string(),
  lat: z.number(),
  lng: z.number(),
});
export type SavedPlace = z.infer<typeof savedPlaceSchema>;

export const savedPlacesResponseSchema = z.object({
  savedPlaces: z.array(savedPlaceSchema),
});
export type SavedPlacesResponse = z.infer<typeof savedPlacesResponseSchema>;

export const savedPlaceInputSchema = z.object({
  label: z.string().trim().min(1, 'Give this place a name').max(60),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type SavedPlaceInput = z.infer<typeof savedPlaceInputSchema>;

export const putSavedPlacesRequestSchema = z.object({
  savedPlaces: z.array(savedPlaceInputSchema).max(10, 'Keep at most 10 saved places'),
});
export type PutSavedPlacesRequest = z.infer<typeof putSavedPlacesRequestSchema>;

export const routePreviewRequestSchema = z.object({
  waypoints: z
    .array(latLngSchema)
    .min(2, 'A route needs at least two waypoints')
    .max(25, 'Too many waypoints'),
});
export type RoutePreviewRequest = z.infer<typeof routePreviewRequestSchema>;

export const routePreviewResponseSchema = z.object({
  geometry: z.array(latLngSchema),
  distanceM: z.number().nonnegative(),
  durationS: z.number().nonnegative(),
});
export type RoutePreviewResponse = z.infer<typeof routePreviewResponseSchema>;

/** First, human-sized part of a Nominatim display name ("Library, Main Road, …"). */
export function shortPlaceName(label: string): string {
  const first = label.split(',')[0]?.trim() ?? '';
  return first.length > 0 ? first : label.trim();
}

/** Displays a coordinate fallback when no address label could be resolved. */
export function formatLatLng(point: LatLngPoint): string {
  return `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`;
}
