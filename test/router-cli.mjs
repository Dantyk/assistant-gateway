#!/usr/bin/env node
/**
 * Router CLI (test/router-cli.mjs)
 * Usage:
 *   node test/router-cli.mjs --msg "zmeň heslo na wifi" [--role parent] [--actor lubo] [--json] [--semantic-url http://127.0.0.1:8090]
 *
 * Notes:
 * - Expects an existing router at: src/router/route.mjs (ESM).
 * - Does NOT modify repo state; purely a runner.
 * - Avoids external deps; minimal arg parsing.
 */

import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

// ---------- tiny arg parser ----------
function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    } else {
      (args._ ??= []).push(a);
    }
  }
  return args;
}

const args = parseArgs(process.argv);
if (!args.msg && !args._?.length) {
  console.error(`Usage:
  node test/router-cli.mjs --msg "zmeň heslo na wifi" [--role parent] [--actor lubo] [--json] [--semantic-url http://127.0.0.1:8090]
  `);
  process.exit(1);
}

const message = args.msg ?? args._.join(' ');
const role    = args.role ?? 'parent';
const actor   = args.actor ?? 'dev';
const wantJson = !!args.json;
const semanticUrl = args['semantic-url'] || null;

// ---------- build ctx passed to router ----------
function mkCtx() {
  const ctx = {
    actor,
    role,
    // Priors: last domain memory (stub). Integrate with notes plugin later.
    priors: {
      lastDomain: async (who) => null
    },
    // Capabilities: naive match (always 1). Replace with real matcher if available.
    capabilities: {
      match: (domainObj, text) => 1
    },
    // Semantic similarity: optional http call to local embedder; otherwise 0.
    semantic: {
      similarity: async (text, domainObj) => {
        if (!semanticUrl) return 0;
        try {
          const res = await fetch(semanticUrl.replace(/\/+$/,'') + '/similarity', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ text, domain: domainObj?.name ?? domainObj })
          });
          const j = await res.json();
          return typeof j.score === 'number' ? j.score : 0;
        } catch (e) {
          return 0;
        }
      }
    }
  };
  return ctx;
}

// ---------- dynamic import of router ----------
const __dirname = dirname(fileURLToPath(import.meta.url));
const routerPath = resolve(__dirname, '..', 'src', 'router', 'route.mjs');

let route;
try {
  ({ route } = await import(routerPath));
} catch (err) {
  console.error(`[ERROR] Could not import router at ${routerPath}.
Make sure the file exists (src/router/route.mjs) and exports:  export async function route(message, ctx) { ... }

Original error:`, err.message || err);
  process.exit(2);
}

// ---------- run ----------
const ctx = mkCtx();
let result;
try {
  result = await route(message, ctx);
} catch (e) {
  console.error('[ERROR] route() threw:', e?.message || e);
  process.exit(3);
}

// ---------- pretty print ----------
function printHuman(r) {
  if (r?.action === 'ask_user') {
    console.log('— Disambiguation required —');
    console.log(r.message || '(no message)');
    if (Array.isArray(r.options)) console.log('Options:', r.options.join(' | '));
    process.exit(0);
  }
  const domain = r?.domain ?? '(none)';
  console.log(`Chosen domain: ${domain}`);
  if (Array.isArray(r?.all)) {
    console.log('Top candidates:');
    for (const c of r.all.slice(0, 5)) {
      const s = (c.score ?? 0).toFixed(3);
      const kw = c.signals?.keyword ?? 0;
      const rx = c.signals?.regex ?? 0;
      const cap = c.signals?.capability ?? 0;
      console.log(` - ${c.domainName || c.domain || c.name}: score=${s} semantic=${c.semantic ?? 0} kw=${kw.toFixed(2)} rx=${rx.toFixed(2)} cap=${cap.toFixed(2)} prior=${c.prior ?? 0}`);
    }
  } else if (r?.reason) {
    console.log('Reason:', typeof r.reason === 'string' ? r.reason : JSON.stringify(r.reason));
  }
}

if (wantJson) {
  console.log(JSON.stringify({ input: { message, role, actor }, output: result }, null, 2));
} else {
  console.log(`Message: ${message}`);
  console.log(`Role: ${role}  Actor: ${actor}`);
  printHuman(result);
}
