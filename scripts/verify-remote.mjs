#!/usr/bin/env node
// Verify remote instance readiness and metrics from a given base URL
// Usage:
//   node scripts/verify-remote.mjs http://192.168.1.195:7777
//   TARGET_BASE=http://192.168.1.195:7777 node scripts/verify-remote.mjs

const BASE = process.argv[2] || process.env.TARGET_BASE || 'http://localhost:7777';

async function main() {
  console.log(`[verify-remote] Target: ${BASE}`);
  const readyUrl = `${BASE.replace(/\/$/, '')}/readyz`;
  const metricsUrl = `${BASE.replace(/\/$/, '')}/metrics`;

  try {
    const r = await fetch(readyUrl);
    const txt = await r.text();
    console.log(`[verify-remote] /readyz status: ${r.status}`);
    console.log(`[verify-remote] /readyz body: ${txt}`);
  } catch (err) {
    console.error('[verify-remote] /readyz failed:', err.message);
  }

  try {
    const m = await fetch(metricsUrl);
    const text = await m.text();
    console.log(`[verify-remote] /metrics status: ${m.status}`);
    const lines = text.split(/\r?\n/).filter(Boolean);
    const interesting = lines.filter(l => l.startsWith('assistant_requests_total') || l.startsWith('assistant_request_duration_seconds'));
    // Heuristics to detect prom-client default metrics
    const looksProm = lines.some(l => l.includes('process_cpu_user_seconds_total') || l.includes('process_start_time_seconds') || l.includes('nodejs_eventloop_lag_seconds'));
    console.log('[verify-remote] exporter:', looksProm ? 'prom-client' : 'custom');
    console.log('[verify-remote] metrics preview:\n' + interesting.slice(0, 15).join('\n'));
  } catch (err) {
    console.error('[verify-remote] /metrics failed:', err.message);
  }
}

main().catch(e => { console.error(e); process.exit(1); });
