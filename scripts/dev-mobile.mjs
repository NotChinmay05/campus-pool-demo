#!/usr/bin/env node
/**
 * Starts the Expo dev server with the repo-root .env loaded.
 *
 * Expo CLI only reads .env files from apps/mobile, but Campus Pool keeps a
 * single .env at the repo root. Variables in process.env are inherited by the
 * Expo CLI and inlined for EXPO_PUBLIC_* constants at bundle time.
 */
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: join(root, '.env'), quiet: true });

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const child = spawn(
  npm,
  ['--workspace', '@campus-pool/mobile', 'run', 'start', ...process.argv.slice(2)],
  { stdio: 'inherit', env: process.env },
);

child.on('error', (error) => {
  console.error(`Failed to start Expo: ${error.message}`);
  process.exit(1);
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
