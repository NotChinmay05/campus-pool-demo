import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';

const apps: Awaited<ReturnType<typeof buildApp>>[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

async function makeApp(databaseOk: boolean, routingOk: boolean) {
  const app = await buildApp({
    checkDatabase: async () => databaseOk,
    checkRouting: async () => routingOk,
    corsOrigins: ['http://localhost:5173'],
  });
  apps.push(app);
  return app;
}

describe('GET /health', () => {
  it('reports ok when the database and routing engine answer', async () => {
    const app = await makeApp(true, true);
    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.status).toBe('ok');
    expect(body.checks).toEqual({ api: 'ok', database: 'ok', routing: 'ok' });
    expect(new Date(body.timestamp).toString()).not.toBe('Invalid Date');
  });

  it('is degraded when routing is down', async () => {
    const app = await makeApp(true, false);
    const response = await app.inject({ method: 'GET', url: '/health' });

    const body = response.json();
    expect(response.statusCode).toBe(200);
    expect(body.status).toBe('degraded');
    expect(body.checks.database).toBe('ok');
    expect(body.checks.routing).toBe('down');
  });

  it('is degraded when the database is down', async () => {
    const app = await makeApp(false, true);
    const response = await app.inject({ method: 'GET', url: '/health' });

    const body = response.json();
    expect(body.status).toBe('degraded');
    expect(body.checks.database).toBe('down');
    expect(body.checks.routing).toBe('ok');
  });
});

describe('error contract', () => {
  it('returns the documented shape for unknown routes, with a request id', async () => {
    const app = await makeApp(true, true);
    const response = await app.inject({
      method: 'GET',
      url: '/does-not-exist',
      headers: { 'x-request-id': 'test-request-id' },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route GET /does-not-exist not found',
        requestId: 'test-request-id',
      },
    });
  });
});
