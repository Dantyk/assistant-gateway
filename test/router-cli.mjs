#!/usr/bin/env node
/**
 * Router CLI (test/router-cli.mjs)
 * Usage:
 *   node test/router-cli.mjs --msg "zmeň heslo na wifi" [--role parent] [--actor lubo] [--json]
 *
 * Options:
 *   --msg "text"         Message to route
 *   --role <role>        User role (admin/parent/kid/guest) [default: parent]
 *   --actor <actor>      User ID [default: dev]
 *   --json               Output JSON format
 *   --use-legacy         Use legacy domain-router (deprecated, will be removed)
 *   --semantic-url URL   (legacy) External semantic service URL
 *
 * Notes:
 * - DEFAULT: Uses capability-based routing (planner.mjs)
 * - LEGACY: Use --use-legacy to test old domain-router (deprecated)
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
  node test/router-cli.mjs --msg "text" [--role parent] [--actor lubo] [--json]
  
Options:
  --use-legacy    Use legacy domain-router (deprecated)
  `);
  process.exit(1);
}

const message = args.msg ?? args._.join(' ');
const role    = args.role ?? 'parent';
const actor   = args.actor ?? 'dev';
const wantJson = !!args.json;
const useLegacy = !!args['use-legacy'];  // Flipped: legacy is now opt-in
const semanticUrl = args['semantic-url'] || null;

// ---------- NEW: Use planner (capability-based routing) ----------
async function runWithPlanner(loadConfig, plan) {
  const cfg = await loadConfig();
  
  const context = {
    cfg,
    role,
    lastProfile: null  // Will be loaded from notes if available
  };
  
  const result = await plan({
    text: message,
    user: actor,
    context
  });
  
  return result;
}

// ---------- LEGACY: build ctx passed to old domain-router ----------
async function mkCtx() {
  // Load config for semantic settings
  let config;
  try {
    config = loadConfig();
  } catch (e) {
    console.warn('[WARN] Could not load config:', e.message);
    config = {};
  }

  const semanticConfig = config.domains_router?.semantic;
  const useLocalEmbeddings = !semanticUrl && semanticConfig?.enabled && semanticConfig?.provider === 'local';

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
    // Semantic similarity: local embeddings or HTTP call
    semantic: {
      similarity: async (text, domainObj) => {
        // Option 1: Use local embedding service
        if (useLocalEmbeddings) {
          try {
            const domainName = domainObj?.name ?? String(domainObj);
            const queryEmb = await embeddingService.generateQueryEmbedding(text, semanticConfig);
            
            // For simplicity, generate embedding for domain name and compare
            // In production, you'd cache domain embeddings or use examples
            const domainEmb = await embeddingService.generateQueryEmbedding(domainName, semanticConfig);
            
            // Cosine similarity
            let dot = 0, normA = 0, normB = 0;
            for (let i = 0; i < queryEmb.length; i++) {
              dot += queryEmb[i] * domainEmb[i];
              normA += queryEmb[i] * queryEmb[i];
              normB += domainEmb[i] * domainEmb[i];
            }
            const sim = dot / (Math.sqrt(normA) * Math.sqrt(normB));
            return sim;
          } catch (e) {
            console.warn('[WARN] Local embedding failed:', e.message);
            return 0;
          }
        }
        
        // Option 2: HTTP call to external embedder
        if (semanticUrl) {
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
        
        // Option 3: No semantic support
        return 0;
      }
    }
  };
  return ctx;
}

// ---------- dynamic import of router ----------
const __dirname = dirname(fileURLToPath(import.meta.url));
const routerPath = resolve(__dirname, '..', 'src', 'router', 'route.mjs');
const plannerPath = resolve(__dirname, '..', 'src', 'core', 'router', 'planner.mjs');
const embeddingPath = resolve(__dirname, '..', 'src', 'core', 'embedding', 'embedding-service.mjs');
const loaderPath = resolve(__dirname, '..', 'src', 'core', 'loader.mjs');

let route, plan, embeddingService, loadConfig;
try {
  if (useLegacy) {
    // LEGACY: Use old domain-router (deprecated)
    ({ route } = await import(routerPath));
  } else {
    // DEFAULT: Use capability-based planner
    ({ plan } = await import(plannerPath));
  }
  ({ embeddingService } = await import(embeddingPath));
  ({ loadConfig } = await import(loaderPath));
} catch (err) {
  console.error(`[ERROR] Could not import required modules.

Original error:`, err.message || err);
  process.exit(2);
}

// ---------- run ----------
let result;
try {
  if (useLegacy) {
    // LEGACY path
    console.warn('[WARN] Using legacy domain-router. This will be removed soon. Use planner (default) instead.');
    const ctx = await mkCtx();
    result = await route({ text: message }, ctx);
  } else {
    // DEFAULT: Use planner
    console.log('[INFO] Using capability-based planner (default)');
    result = await runWithPlanner(loadConfig, plan);
  }
} catch (e) {
  console.error('[ERROR] routing threw:', e?.message || e);
  if (e?.stack) console.error(e.stack);
  process.exit(3);
}

// ---------- pretty print ----------
function printHuman(r) {
  // NEW planner format
  if (r?.action) {
    console.log(`Action: ${r.action}`);
    
    if (r.action === 'execute') {
      console.log(`Selected adapter: ${r.selectedAdapterId || '(none)'}`);
      console.log(`Capability: ${r.capabilityId || '(none)'}`);
      console.log(`Confidence: ${r.confidence?.toFixed(3) || 'N/A'}`);
      console.log(`Plugin: ${r.plugin || '(none)'}`);
      console.log(`Operation: ${r.operation || '(none)'}`);
    } else if (r.action === 'disambiguate') {
      console.log(`Reason: ${r.reason || '(need user input)'}`);
      if (r.candidates?.length > 0) {
        console.log('Candidates:');
        for (const c of r.candidates.slice(0, 5)) {
          console.log(`  - ${c.adapterId}: score=${c.score?.toFixed(3)} ${c.blocked ? '[BLOCKED]' : ''}`);
        }
      }
    } else if (r.action === 'forbidden') {
      console.log(`Reason: ${r.reason || 'ACL denied'}`);
      console.log(`Capability: ${r.capabilityId || '(none)'}`);
    } else if (r.action === 'no_capability') {
      console.log(`Reason: ${r.reason || 'No matching capability'}`);
    }
    
    return;
  }
  
  // LEGACY domain-router format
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
