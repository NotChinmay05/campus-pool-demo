import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  PlaceSearchQuerySchema,
  ReverseRequestSchema,
  SnapRequestSchema,
  RoutePreviewRequestSchema,
  ServiceAreaValidateRequestSchema,
  PlaceSearchResponseSchema,
} from '@campus-pool/shared';
import { notFound } from '../../services/errors.js';
import {
  searchPlaces,
  reverseGeocode,
  snapPoint,
  pickupPointsNear,
  validateServiceArea,
} from '../../services/places.js';
import { getRoute } from '../../services/osrm.js';

const placeRoutes: FastifyPluginAsync = async (app) => {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/places/search',
    { schema: { querystring: PlaceSearchQuerySchema } },
    async (request) => {
      const results = await searchPlaces(
        request.query.q,
        request.query.near,
        request.query.limit,
      );
      return PlaceSearchResponseSchema.parse({ results });
    },
  );

  r.post('/places/geocode', async (request) => {
    const body = request.body as { address?: string } | undefined;
    if (!body?.address) throw notFound('Address is required');
    const results = await searchPlaces(body.address, undefined, 1);
    if (!results[0]) throw notFound('Address not found');
    return { place: results[0] };
  });

  r.post(
    '/places/reverse',
    { schema: { body: ReverseRequestSchema } },
    async (request) => {
      return reverseGeocode({ lat: request.body.lat, lng: request.body.lng });
    },
  );

  r.post(
    '/places/snap',
    { schema: { body: SnapRequestSchema } },
    async (request) => {
      return snapPoint(
        { lat: request.body.point.lat, lng: request.body.point.lng },
        request.body.profile,
      );
    },
  );

  r.get('/places/pickup-points', async (request) => {
    const query = request.query as { near?: string; radius_m?: string };
    let near = { lat: 12.9141, lng: 77.6101 };
    if (query.near) {
      const [lat, lng] = query.near.split(',').map(Number);
      if (Number.isFinite(lat) && Number.isFinite(lng)) near = { lat, lng };
    }
    const radius = Number(query.radius_m ?? 2000) || 2000;
    return { pickup_points: pickupPointsNear(near, radius) };
  });

  r.post(
    '/routes/preview',
    { schema: { body: RoutePreviewRequestSchema } },
    async (request) => {
      const points = [request.body.origin, ...(request.body.waypoints ?? []), request.body.destination];
      const route = await getRoute(request.body.profile, points);
      return {
        distance_m: route.distanceM,
        duration_s: route.durationS,
        polyline: route.polyline,
        coordinates: route.coordinates,
        source: route.source,
      };
    },
  );

  r.post(
    '/service-area/validate',
    { schema: { body: ServiceAreaValidateRequestSchema } },
    async (request) => {
      return validateServiceArea(request.body.points, app.configService);
    },
  );
};

export default placeRoutes;
