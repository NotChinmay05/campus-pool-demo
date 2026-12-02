import fp from 'fastify-plugin';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { ERROR_CODES } from '@campus-pool/shared';
import { AppError } from '../services/errors.js';

export default fp(async (app) => {
  app.setErrorHandler((error: Error & { validation?: unknown; statusCode?: number }, request, reply) => {
    if (error instanceof AppError) {
      reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
          request_id: request.id,
        },
      });
      return;
    }

    if (error instanceof ZodError) {
      reply.status(400).send({
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Request validation failed',
          details: { issues: error.issues },
          request_id: request.id,
        },
      });
      return;
    }

    if (error.validation) {
      reply.status(400).send({
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: error.message,
          details: { validation: error.validation },
          request_id: request.id,
        },
      });
      return;
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        reply.status(409).send({
          error: {
            code: ERROR_CODES.CONFLICT,
            message: 'A record with these details already exists',
            details: { fields: error.meta?.target },
            request_id: request.id,
          },
        });
        return;
      }
      if (error.code === 'P2025') {
        reply.status(404).send({
          error: {
            code: ERROR_CODES.NOT_FOUND,
            message: 'Record not found',
            request_id: request.id,
          },
        });
        return;
      }
    }

    const status = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;
    if (status >= 500) request.log.error({ err: error }, 'unhandled error');
    reply.status(status).send({
      error: {
        code: status === 429 ? ERROR_CODES.RATE_LIMITED : status >= 500 ? ERROR_CODES.INTERNAL : ERROR_CODES.VALIDATION_ERROR,
        message: status >= 500 ? 'Internal server error' : error.message,
        request_id: request.id,
      },
    });
  });

  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send({
      error: {
        code: ERROR_CODES.NOT_FOUND,
        message: `Route ${request.method} ${request.url} not found`,
        request_id: request.id,
      },
    });
  });
});
