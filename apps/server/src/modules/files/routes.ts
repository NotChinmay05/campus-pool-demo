import type { FastifyPluginAsync } from 'fastify';
import { createReadStream, existsSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { env } from '../../config.js';
import { forbidden, notFound, unauthenticated } from '../../services/errors.js';

const FileParamsSchema = z.object({ name: z.string().min(1).max(200) });

const contentTypeFor = (name: string): string => {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.pdf') return 'application/pdf';
  return 'application/octet-stream';
};

const fileRoutes: FastifyPluginAsync = async (app) => {
  app.get('/files/:name', async (request, reply) => {
    const parsed = FileParamsSchema.safeParse(request.params);
    if (!parsed.success) throw notFound('File not found');
    const name = path.basename(parsed.data.name);
    const token =
      (request.headers.authorization?.startsWith('Bearer ')
        ? request.headers.authorization.slice(7)
        : undefined) ?? (request.query as { access_token?: string }).access_token;
    if (!token) throw unauthenticated();
    try {
      const payload = app.jwt.verify<{ kind?: string; sub: string }>(token);
      if (payload.kind !== 'user' && payload.kind !== 'admin') throw forbidden();
    } catch {
      throw unauthenticated('Invalid file access token');
    }
    const filePath = path.join(env.uploadDir, name);
    if (!filePath.startsWith(env.uploadDir) || !existsSync(filePath)) throw notFound('File not found');
    reply.header('Cache-Control', 'private, max-age=300');
    reply.type(contentTypeFor(name));
    return reply.send(createReadStream(filePath));
  });
};

export default fileRoutes;
