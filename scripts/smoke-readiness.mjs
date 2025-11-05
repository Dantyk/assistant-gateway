#!/usr/bin/env node
// Simple smoke test: spawn server, poll /readyz and /metrics, then shutdown
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const PORT = process.env.PORT || '7777';
const JOBS_DISABLED = process.env.JOBS_DISABLED ?? 'true';

function log(msg, obj) {
  if (obj) console.log(msg, obj); else console.log(msg);
}

async function httpGet(url) {
  const res = await fetch(url);
  const text = await res.text();
  return { status: res.status, text };
}

async function run() {
  if (!process.env.OPENAI_API_KEY) {
    console.warn('[smoke] Warning: OPENAI_API_KEY is not set; server may refuse to start. Make sure .env is loaded when starting via npm scripts.');
  }

  log('[smoke] Starting server...');
  const child = spawn(process.execPath, ['src/server.mjs'], {
    env: { ...process.env, PORT, JOBS_DISABLED },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let started = false;
  child.stdout.on('data', d => {
    const s = d.toString();
    process.stdout.write(s);
    if (s.includes('System ready for traffic')) started = true;
  });
  child.stderr.on('data', d => process.stderr.write(d.toString()));

  const deadline = Date.now() + 12000;
  while (Date.now() < deadline && !started) {
    await delay(250);
  }

  // Try polling /readyz regardless of log
  let ready = false;
  const readyDeadline = Date.now() + 8000;
  while (Date.now() < readyDeadline && !ready) {
    try {
      const res = await httpGet(`http://localhost:${PORT}/readyz`);
      if (res.status === 200 && res.text.includes('ok')) {
        ready = true;
        console.log('[smoke] /readyz OK');
        break;
      }
    } catch {}
    await delay(250);
  }

  if (!ready) {
    console.error('[smoke] Server not ready in time');
  } else {
    try {
      const m = await httpGet(`http://localhost:${PORT}/metrics`);
      console.log('[smoke] /metrics status:', m.status);
      // Print a few key lines if present
      const lines = m.text.split(/\r?\n/).filter(Boolean);
      const interesting = lines.filter(l => l.startsWith('assistant_requests_total') || l.startsWith('assistant_request_duration_seconds'));
      console.log('[smoke] metrics preview:\n' + interesting.slice(0, 10).join('\n'));
    } catch (err) {
      console.error('[smoke] /metrics failed:', err.message);
    }
  }

  // Shutdown server
  log('[smoke] Stopping server...');
  try { child.kill('SIGINT'); } catch {}
  const exitDeadline = Date.now() + 4000;
  while (Date.now() < exitDeadline) {
    if (child.exitCode !== null) break;
    await delay(100);
  }
  if (child.exitCode === null) {
    try { child.kill('SIGKILL'); } catch {}
  }
  console.log('[smoke] Done');
}

run().catch(err => {
  console.error('[smoke] Error:', err);
  process.exit(1);
});
