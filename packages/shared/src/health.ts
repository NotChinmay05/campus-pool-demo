import { z } from 'zod';

export const healthCheckSchema = z.enum(['ok', 'down']);

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  checks: z.object({
    api: z.literal('ok'),
    database: healthCheckSchema,
    routing: healthCheckSchema,
  }),
  timestamp: z.string().datetime(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
