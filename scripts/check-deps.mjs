#!/usr/bin/env node
import 'dotenv/config';
import { createRequire } from 'module';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const args = new Set(process.argv.slice(2));
const STRICT = args.has('--strict');

function fail(msg) {
  console.error('✗', msg);
  if (STRICT) process.exit(1);
}

function ok(msg) {
  console.log('✓', msg);
}

(async () => {
  // Node version
  const [maj, min] = process.versions.node.split('.').map(x => parseInt(x, 10));
  if (maj < 18 || (maj === 18 && min < 17)) {
    fail(`Node 18.17+ required, found ${process.versions.node}`);
  } else {
    ok(`Node ${process.versions.node}`);
  }

  // .env (nepovinné, ale odporúčané)
  const envFile = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envFile)) {
    console.warn('! .env neexistuje (použijú sa systémové env premenné)');
  } else {
    ok('.env present');
  }

  // Required env
  if (!process.env.OPENAI_API_KEY) {
    fail('Missing env: OPENAI_API_KEY');
  } else {
    ok('OPENAI_API_KEY OK');
  }

  // Packages
  const req = createRequire(import.meta.url);
  const pkgs = ['express','openai','helmet','cors','morgan','compression','express-rate-limit','yaml','better-sqlite3'];
  for (const p of pkgs) {
    try { req(p); ok(`dep ${p}`); }
    catch { fail(`dep missing: ${p} (npm i ${p})`); }
  }

  if (!STRICT) console.log('✓ Dependencies OK');
})();
