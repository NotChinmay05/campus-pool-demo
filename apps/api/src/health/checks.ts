import type { PrismaClient } from '@prisma/client';
import type { LatLng } from '@campus-pool/shared';

const DEFAULT_TIMEOUT_MS = 3000;

/** Runs a promise with a hard timeout, even when the work cannot be aborted. */
async function withTimeout<T>(work: () => Promise<T>, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('health check timed out')), timeoutMs);
  });
  try {
    return await Promise.race([work(), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** True when Postgres answers a trivial query within the timeout. */
export async function checkDatabase(prisma: PrismaClient): Promise<boolean> {
  try {
    await withTimeout(() => prisma.$queryRaw`SELECT 1`);
    return true;
  } catch {
    return false;
  }
}

/**
 * True when OSRM answers a nearest-road query at the campus centre and has
 * data there. `NoSegment` means the engine is up but the extract does not
 * cover the configured campus, which must be visible as "down" to the owner.
 */
export async function checkRouting(
  osrmUrl: string,
  campusCenter: LatLng,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const base = osrmUrl.replace(/\/+$/, '');
    const url = `${base}/nearest/v1/driving/${campusCenter.lng},${campusCenter.lat}?number=1`;
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return false;
    const body = (await response.json()) as { code?: string; waypoints?: unknown[] };
    return body.code === 'Ok' && Array.isArray(body.waypoints) && body.waypoints.length > 0;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
