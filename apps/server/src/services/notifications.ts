import type { FastifyInstance } from 'fastify';

/**
 * Notification adapter. The demo delivers notifications through Socket.IO and
 * the in-app event stream. Expo push/email/SMS are intentionally stubbed; the
 * call sites are real, so a provider can be added without changing modules.
 */
export function notifyUser(
  app: FastifyInstance,
  userId: string,
  event: string,
  payload: Record<string, unknown>,
): void {
  app.emitEvent(`user/${userId}`, event, payload);
  // DEMO-STUB: Expo Push / email / SMS fallback.
  app.log.info({ userId, event }, 'notification');
}

export function notifyAdmins(
  app: FastifyInstance,
  event: string,
  payload: Record<string, unknown>,
): void {
  app.emitEvent('admin:live', event, payload);
  app.log.info({ event }, 'admin notification');
}
