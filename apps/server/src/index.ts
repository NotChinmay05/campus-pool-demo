import { buildApp } from './app.js';
import { env } from './config.js';

const app = await buildApp();

async function start(): Promise<void> {
  try {
    await app.listen({ port: env.port, host: env.host });
    app.log.info(
      {
        port: env.port,
        host: env.host,
        college: env.collegeName,
        emailDomain: env.collegeEmailDomain,
        campus: { lat: env.campusLat, lng: env.campusLng },
      },
      'campus-pool server listening',
    );
  } catch (err) {
    app.log.error(err, 'failed to start server');
    process.exit(1);
  }
}

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  app.log.info({ signal }, 'shutting down');
  try {
    await app.close();
    process.exit(0);
  } catch (err) {
    app.log.error(err, 'shutdown failed');
    process.exit(1);
  }
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => void shutdown(signal));
}

await start();
