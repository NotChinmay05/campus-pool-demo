#!/usr/bin/env node
/**
 * Downloads an OpenStreetMap extract and prepares it for OSRM (car + optional foot).
 *
 * Usage:
 *   npm run routing:prepare
 *   npm run routing:prepare -- --force
 *
 * Required env (in the repo-root .env): OSM_EXTRACT_URL.
 * Optional: SERVICE_BBOX="minLng,minLat,maxLng,maxLat" to cut a smaller extract
 * (requires the `osmium` command on PATH; otherwise the full extract is used).
 */
import { spawnSync } from 'node:child_process';
import {
  accessSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  statSync,
} from 'node:fs';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: join(root, '.env'), quiet: true });

const routingDir = join(root, 'routing');
const image = 'osrm/osrm-backend:v5.25.0';
const force = process.argv.includes('--force');
const sourceUrl = process.env.OSM_EXTRACT_URL;
const bbox = (process.env.SERVICE_BBOX ?? '').trim();
const wantFoot = Boolean((process.env.OSRM_FOOT_URL ?? '').trim());

function fail(message) {
  console.error(`\nError: ${message}`);
  process.exit(1);
}

function run(command, args) {
  console.log(`\n$ ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.error) fail(result.error.message);
  if (result.status !== 0) fail(`${command} exited with code ${result.status}`);
}

function dockerOsrm(args) {
  const userArgs =
    typeof process.getuid === 'function'
      ? ['--user', `${process.getuid()}:${process.getgid()}`]
      : [];
  run('docker', ['run', '--rm', ...userArgs, '-v', `${routingDir}:/data`, image, ...args]);
}

async function download(url, destination) {
  if (url.startsWith('file://')) {
    copyFileSync(fileURLToPath(url), destination);
    return;
  }
  if (existsSync(url) && isAbsolute(url)) {
    copyFileSync(url, destination);
    return;
  }

  console.log(`\nDownloading ${url}`);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || !response.body) {
    fail(`download failed with HTTP ${response.status}`);
  }
  const total = Number(response.headers.get('content-length') ?? 0);
  let received = 0;
  let lastReport = 0;
  const body = Readable.fromWeb(response.body);
  body.on('data', (chunk) => {
    received += chunk.length;
    const now = Date.now();
    if (now - lastReport > 2000) {
      const mb = (received / 1024 / 1024).toFixed(1);
      const suffix = total > 0 ? ` / ${(total / 1024 / 1024).toFixed(1)} MB` : ' MB';
      process.stdout.write(`\r  ${mb}${suffix}`);
      lastReport = now;
    }
  });
  const partial = `${destination}.part`;
  await pipeline(body, createWriteStream(partial));
  renameSync(partial, destination);
  process.stdout.write('\n');
}

function cutWithOsmium(input, output) {
  if (!bbox) return input;
  const probe = spawnSync('osmium', ['--version'], { stdio: 'ignore' });
  if (probe.status !== 0) {
    console.warn(
      '\nSERVICE_BBOX is set but the `osmium` command was not found. Using the full extract.\n' +
        'Install osmium-tool (https://osmcode.org/osmium-tool/) to cut it down.',
    );
    return input;
  }
  console.log(`\nCutting extract to bbox ${bbox}`);
  run('osmium', ['extract', '--overwrite', '--bbox', bbox, '-o', output, input]);
  return output;
}

function prepare(label, sourcePbf, outputBase, profile) {
  const osrmMarker = join(routingDir, `${outputBase}.osrm`);
  if (existsSync(osrmMarker) && !force) {
    console.log(`\n${label}: ${outputBase}.osrm already exists, skipping (use --force to rebuild).`);
    return;
  }
  const pbf = join(routingDir, `${outputBase}.osm.pbf`);
  copyFileSync(sourcePbf, pbf);
  dockerOsrm(['osrm-extract', '-p', profile, `/data/${outputBase}.osm.pbf`]);
  dockerOsrm(['osrm-partition', `/data/${outputBase}.osrm`]);
  dockerOsrm(['osrm-customize', `/data/${outputBase}.osrm`]);
  console.log(`${label}: ready (${outputBase}.osrm).`);
}

if (!sourceUrl) {
  fail(
    'OSM_EXTRACT_URL is not set. Add it to .env (for example a Geofabrik region .osm.pbf URL),\n' +
      'then run npm run routing:prepare again.',
  );
}

mkdirSync(routingDir, { recursive: true });
try {
  accessSync(routingDir, constants.W_OK);
} catch {
  fail(
    `routing/ is not writable (${routingDir}).\n` +
      'Docker can create it as root on first run. Fix it with:\n' +
      '  sudo chown -R $(id -u):$(id -g) routing',
  );
}

const sourcePbf = join(routingDir, 'source.osm.pbf');
if (!existsSync(sourcePbf) || force) {
  await download(sourceUrl, sourcePbf);
} else {
  console.log('Using existing routing/source.osm.pbf (use --force to download again).');
}

const sizeMb = statSync(sourcePbf).size / 1024 / 1024;
if (sizeMb < 0.001) fail('downloaded extract is empty');

const carSource = cutWithOsmium(sourcePbf, join(routingDir, 'source-car.osm.pbf'));
prepare('Car routing', carSource, 'data', '/opt/car.lua');

if (wantFoot) {
  const footSource = cutWithOsmium(sourcePbf, join(routingDir, 'source-foot.osm.pbf'));
  prepare('Foot routing', footSource, 'data-foot', '/opt/foot.lua');
}

console.log('\nRouting data prepared.');
console.log('Start the engines with:');
console.log('  npm run db:up');
if (wantFoot) console.log('  docker compose --profile foot up -d osrm-foot');
console.log('\nThen check GET /health and the Routing line in the app.');
