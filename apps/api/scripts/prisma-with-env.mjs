#!/usr/bin/env node
/**
 * Runs the Prisma CLI with the repo-root .env loaded, so `npm run db:migrate`
 * works from the workspace without duplicating secrets in apps/api/.env.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');
dotenv.config({ path: join(repoRoot, '.env'), quiet: true });

const candidates = [
  join(repoRoot, 'node_modules/prisma/build/index.js'),
  join(repoRoot, 'apps/api/node_modules/prisma/build/index.js'),
];
const cli = candidates.find((candidate) => existsSync(candidate));
if (!cli) {
  console.error('Prisma CLI not found. Run npm install first.');
  process.exit(1);
}

const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: process.env,
  cwd: join(repoRoot, 'apps/api'),
});
if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
