#!/usr/bin/env node
// Spustí kontrolu závislostí a potom server
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function run(cmd, args, env = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env } });
    p.on('exit', (code) => code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}`)));
  });
}

(async () => {
  try {
    await run('node', [path.join(__dirname, 'check-deps.mjs')]);
    console.log('✓ Dependencies OK');
    const serverPath = path.resolve(__dirname, '..', 'src', 'server.mjs');
    await import(pathToFileURL(serverPath).href);
  } catch (e) {
    console.error('Startup failed:', e.message || e);
    process.exit(1);
  }
})();
