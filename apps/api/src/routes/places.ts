import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import {
  pickupSuggestionsQuerySchema,
  pickupSuggestionsResponseSchema,
  placeSearchQuerySchema,
  placeSearchResponseSchema,
  putSavedPlacesRequestSchema,
  reverseRequestSchema,
  reverseResponseSchema,
  savedPlacesResponseSchema,
  snapRequestSchema,
  snapResponseSchema,
} from '@campus-pool/shared';
import { getRequestUser, userAuth } from '../auth/request-auth.js';
import type { AuthService } from '../auth/service.js';
import { AppError } from '../errors.js';
import type { PlacesService } from '../modules/places/service.js';

export interface PlacesRouteDependencies {
  service: PlacesService;
  authService: AuthService;
}

/** Place search, snapping, labels and saved places (APP.md Section 10). */
export const placesRoutes: FastifyPluginAsyncZod<{ deps: PlacesRouteDependencies }> = async (
  app,
  { deps },
) => {
  const requireUser = userAuth(deps.authService);
  const searchRateLimit = { rateLimit: { max: 60, timeWindow: '1 minute' } };

  app.get(
    '/v1/places/search',
    {
      preHandler: requireUser,
      schema: {
        querystring: placeSearchQuerySchema,
        response: { 200: placeSearchResponseSchema },
      },
      config: searchRateLimit,
    },
    async (request) => {
      const places = await deps.service.search(
        request.query.q,
        request.query.near ?? null,
        request.query.limit,
      );
      return { places };
    },
  );

  app.post(
    '/v1/places/snap',
    {
      preHandler: requireUser,
      schema: {
        body: snapRequestSchema,
        response: { 200: snapResponseSchema },
      },
      config: searchRateLimit,
    },
    async (request) =>
      deps.service.snap({ lat: request.body.lat, lng: request.body.lng }),
  );

  app.post(
    '/v1/places/reverse',
    {
      preHandler: requireUser,
      schema: {
        body: reverseRequestSchema,
        response: { 200: reverseResponseSchema },
      },
      config: searchRateLimit,
    },
    async (request) => {
      const result = await deps.service.reverse({
        lat: request.body.lat,
        lng: request.body.lng,
      });
      if (!result) {
        throw new AppError(404, 'PLACE_NOT_FOUND', 'No address was found for this point.');
      }
      return result;
    },
  );

  app.get(
    '/v1/places/pickup-suggestions',
    {
      preHandler: requireUser,
      schema: {
        querystring: pickupSuggestionsQuerySchema,
        response: { 200: pickupSuggestionsResponseSchema },
      },
      config: searchRateLimit,
    },
    async (request) => {
      const places = await deps.service.pickupSuggestions(
        getRequestUser(request).id,
        request.query.near ?? null,
        request.query.limit,
      );
      return { places };
    },
  );

  app.get(
    '/v1/me/saved-places',
    {
      preHandler: requireUser,
      schema: { response: { 200: savedPlacesResponseSchema } },
    },
    async (request) => {
      const savedPlaces = await deps.service.listSavedPlaces(getRequestUser(request).id);
      return { savedPlaces };
    },
  );

  app.put(
    '/v1/me/saved-places',
    {
      preHandler: requireUser,
      schema: {
        body: putSavedPlacesRequestSchema,
        response: { 200: savedPlacesResponseSchema },
      },
    },
    async (request) => {
      const savedPlaces = await deps.service.replaceSavedPlaces(
        getRequestUser(request).id,
        request.body.savedPlaces,
      );
      return { savedPlaces };
    },
  );
};
