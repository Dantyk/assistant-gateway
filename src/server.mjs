// src/server.mjs

// OpenTelemetry initialization (before any other imports)
if (process.env.OTEL_ENABLED === 'true') {
  const { otel } = await import('./otel/init.mjs');
  await otel.start();
  process.on('SIGTERM', () => otel.shutdown().catch(()=>{}));
}

import 'dotenv/config';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import OpenAI from 'openai';

import { loadAllConfigs } from './core/config/load-all.mjs';
import { validateAllConfigs } from './core/config/validator.mjs';
import { loadUsersConfig } from './core/auth/load-users-config.mjs';
import { loadAllPlugins } from './core/plugins/loader.mjs';
import { setRegistry } from './core/plugins/registry.mjs';
import { initDispatcher, dispatchToolCall, dispatchViaPlan } from './core/exec/dispatcher.mjs';
import { buildPromptFromProfileStack, getPromptForPlan, buildProfileMemoryFragment } from './core/prompt/prompt-builder.mjs';
import { plan, getAdapterLabel } from './core/router/planner.mjs';
import { getPending, deletePending, gc as gcPendingStore } from './core/confirm/pending-store.mjs';
import { saveLastProfile } from './core/router/profile-resolver.mjs';
import { resolveUserRole } from './core/auth/role-resolver.mjs';
import { resolveUserFromIP } from './core/auth/ip-to-user-mapping.mjs';
import { redactUserInput } from './core/telemetry/redact.mjs';
import { RateLimiter, rateLimitMiddleware } from './core/http/rate-limit.mjs';
import { healthCheck as vectorHealthCheck } from './core/vector/vector-store.mjs';
import { metrics, collectMetrics, configureAnonymization, anonymize } from './core/telemetry/metrics.mjs';
import { logger } from './core/telemetry/logger.mjs';
import * as memoryStore from './core/memory/memory-store.mjs';
import { summarizeIfNeeded } from './core/memory/memory-summarizer.mjs';
import { audioHints, hasTechnicalContent } from './core/tts/audioHints.mjs';
// Jobs API and queue are imported lazily to avoid native addon issues on some environments (e.g., UNC paths on Windows)
let jobsRouter = null;
let setupJobQueue = null;
let shutdownJobQueue = null;

// ───────────────────────────────────────────────────────────────────────────────
// Startup checks
// ───────────────────────────────────────────────────────────────────────────────
console.log('🔍 Checking prerequisites...');

// Check OPENAI_API_KEY
if (!process.env.OPENAI_API_KEY) {
  console.error('❌ Chýba OPENAI_API_KEY v prostredí.');
  process.exit(1);
}
console.log('✅ OPENAI_API_KEY configured');

// Check configuration files
const configPaths = [
  './config/assistant.yaml',
  './config/instances/global_notes.yaml',
  './data/instances/notes.db'
];
for (const path of configPaths) {
  if (!fs.existsSync(path)) {
    console.warn(`⚠️  ${path} not found`);
  } else {
    console.log(`✅ ${path}`);
  }
}

console.log('✅ Prerequisites check completed\n');

// ───────────────────────────────────────────────────────────────────────────────
// Konfigurácia & OpenAI
// ───────────────────────────────────────────────────────────────────────────────
const cfg = loadAllConfigs('./config');

// Check for split config mode or legacy single-file mode
if (!cfg.__sources.security || !cfg.__sources.runtime) {
  console.warn('⚠️  LEGACY MODE: Using monolithic assistant.yaml. Consider splitting into security.yaml and runtime.yaml for better organization.');
  console.warn('   See README.md "Configuration Split" section for details.');
}

// Validate all configurations (fail-fast on schema errors)
const validationResult = validateAllConfigs({
  assistant: cfg,
  security: cfg.__sources.security ? cfg : null,
  runtime: cfg.__sources.runtime ? cfg : null
});

if (!validationResult.valid) {
  console.error(`❌ Invalid configuration in ${validationResult.source}:`, validationResult.errors);
  process.exit(1);
}
console.log('✅ Configuration validated');

// Load and register plugins (fail-fast on plugin errors)
console.log('🔌 Loading plugins...');
const pluginRegistry = await loadAllPlugins();
setRegistry(pluginRegistry);
console.log('✅ Plugin registry initialized');

// Load external users configuration
if (cfg.auth?.users_config) {
  cfg.auth = await loadUsersConfig(cfg.auth);
}

const serverCfg = cfg.server || {};
const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';

// Readiness tracking (set to true after all initialization)
let isReady = false;

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// ───────────────────────────────────────────────────────────────────────────────
// Optional Prometheus client (when enabled in config)
// ───────────────────────────────────────────────────────────────────────────────
let promClient = null;
let httpReqHistogram = null;

if (serverCfg?.telemetry?.prom_client === true) {
  try {
    promClient = await import('prom-client');
    promClient.default.collectDefaultMetrics();
    httpReqHistogram = new promClient.default.Histogram({
      name: 'http_request_duration_seconds',
      help: 'HTTP request latency in seconds',
      labelNames: ['route', 'method', 'status']
    });
    logger.info('Prometheus client enabled (prom-client)');
  } catch (err) {
    logger.error('Failed to initialize prom-client', { error: err.message });
  }
}

// Configure metrics anonymization
if (serverCfg?.telemetry?.anonymize === true) {
  configureAnonymization(true);
  logger.info('Metrics anonymization enabled (actor IDs will be hashed)');
}

// ───────────────────────────────────────────────────────────────────────────────
/** Pomocné: identifikácia "aktéra" pre learning routery (ak ich implementuješ) */
function parseCookie(header) {
  const out = {};
  if (!header) return out;
  header.split(';').forEach(kv => {
    const i = kv.indexOf('=');
    if (i > -1) out[kv.slice(0, i).trim()] = decodeURIComponent(kv.slice(i + 1));
  });
  return out;
}
function resolveActor(req, order = ['header.X-User-ID', 'cookie.user_id', 'header.X-Device-ID', 'ip']) {
  const cookies = parseCookie(req.headers?.cookie || '');
  for (const key of order) {
    if (key.startsWith('header.')) {
      const h = key.slice('header.'.length);
      const v = req.headers[h.toLowerCase()];
      if (v) return String(Array.isArray(v) ? v[0] : v);
    }
    if (key.startsWith('cookie.')) {
      const c = key.slice('cookie.'.length);
      if (cookies[c]) return String(cookies[c]);
    }
    if (key === 'ip') {
      // ak je trust_proxy true, Express .ip už zohľadní X-Forwarded-For
      return req.ip || (req.connection && req.connection.remoteAddress) || 'unknown';
    }
  }
  return 'unknown';
}

// ───────────────────────────────────────────────────────────────────────────────
// Express server
// ───────────────────────────────────────────────────────────────────────────────
const app = express();
app.disable('x-powered-by');
if (serverCfg.trust_proxy) app.set('trust proxy', 1);

// Correlation ID middleware (attach to every request)
import { randomUUID } from 'node:crypto';
app.use((req, res, next) => {
  const cid = req.header('x-correlation-id') || randomUUID();
  req.correlationId = cid;
  res.setHeader('x-correlation-id', cid);
  next();
});

// Optional prom-client HTTP middleware
if (httpReqHistogram) {
  app.use((req, res, next) => {
    const end = httpReqHistogram.startTimer({ route: req.path, method: req.method });
    res.on('finish', () => end({ status: String(res.statusCode) }));
    next();
  });
}

// Initialize per-actor rate limiter
const rateLimiterCfg = cfg.rate_limit || {};
const actorRateLimiter = new RateLimiter({
  capacity: rateLimiterCfg.capacity || 20,
  refillRate: rateLimiterCfg.refill_rate || 2,
  refillInterval: rateLimiterCfg.refill_interval || 1000
});

// Create per-role rate limiters (if configured)
const roleLimiters = {};
if (rateLimiterCfg.roles) {
  for (const [role, limits] of Object.entries(rateLimiterCfg.roles)) {
    roleLimiters[role] = new RateLimiter({
      capacity: limits.points,
      refillRate: Math.ceil(limits.points / (limits.durationSec || 60)), // distribute evenly
      refillInterval: 1000 // 1 second
    });
    logger.info(`Created rate limiter for role: ${role}`, { points: limits.points, durationSec: limits.durationSec });
  }
}

// Helmet – priateľské pre HTTP/LAN (žiadne vynútené COOP/COEP/HTTPS)
app.use(helmet({
  crossOriginOpenerPolicy: false,
  originAgentCluster: false,
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "https://cdn.jsdelivr.net"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      connectSrc: ["'self'", "https://cdn.jsdelivr.net"],
      imgSrc: ["'self'", "data:"],
      workerSrc: ["'self'"],
      manifestSrc: ["'self'"]
    }
  },
  referrerPolicy: { policy: 'no-referrer' }
}));

// CORS - strict whitelist with secure default (includes IPv4/IPv6 loopbacks)
const serverPort = Number(process.env.PORT || 7777);
const defaults = new Set([
  `http://localhost:${serverPort}`,
  `http://127.0.0.1:${serverPort}`,
  `http://[::1]:${serverPort}`
]);
const allowedOrigins = Array.isArray(serverCfg?.cors_allow_origins) && serverCfg.cors_allow_origins.length
  ? new Set(serverCfg.cors_allow_origins)
  : defaults;

app.use(cors({
  origin: (origin, cb) => {
    // Allow same-origin requests (no origin header)
    if (!origin || allowedOrigins.has(origin)) {
      return cb(null, true);
    }
    logger.warn('CORS blocked origin', { origin, allowedOrigins: Array.from(allowedOrigins) });
    return cb(new Error(`CORS blocked: origin "${origin}" not in whitelist`), false);
  },
  credentials: true
}));

app.use(compression());
app.use(morgan('dev'));
app.use(express.json({ limit: '1mb' }));

// statika PWA
app.use('/assistant', express.static('public', { index: 'index.html', etag: true, maxAge: '1h' }));

// Optional API key guard (only enforced when configured)
const API_KEY = serverCfg?.api_key;
if (API_KEY) {
  logger.info('API key authentication enabled');
  app.use('/api', (req, res, next) => {
    const key = req.header('x-api-key');
    if (key && key === API_KEY) return next();
    logger.warn('Unauthorized API access attempt', { 
      ip: req.ip, 
      path: req.path,
      hasKey: !!key
    });
    return res.status(401).json({ ok: false, error: 'Unauthorized (missing or invalid x-api-key)' });
  });
}

// limitovanie API
const rpm = Number.isFinite(serverCfg.rate_limit_per_min) ? serverCfg.rate_limit_per_min : 60;
app.use('/api/', rateLimit({ windowMs: 60 * 1000, max: rpm, standardHeaders: true, legacyHeaders: false }));
app.use('/api/', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

// Per-actor token bucket rate limiting (applied to all /api routes)
app.use('/api/', rateLimitMiddleware(
  actorRateLimiter, 
  resolveActor,
  roleLimiters,
  (req) => req.user?.role || resolveUserRole(req)
));

// ───────────────────────────────────────────────────────────────────────────────
// Job Queue Setup (lazy import; can be disabled via env JOBS_DISABLED=true)
// ───────────────────────────────────────────────────────────────────────────────
const jobQueueCfg = cfg.jobs || {};
const jobsDisabled = String(process.env.JOBS_DISABLED || '').toLowerCase() === 'true';

if (!jobsDisabled) {
  try {
    const jobsModule = await import('./server-jobs.mjs');
    jobsRouter = jobsModule.default;
    setupJobQueue = jobsModule.setupJobQueue;
    shutdownJobQueue = jobsModule.shutdownJobQueue;

    setupJobQueue({
      dbPath: jobQueueCfg.db_path || './data/jobs.db',
      pollInterval: jobQueueCfg.poll_interval || 5000,
      maxRetries: jobQueueCfg.max_retries || 3,
      concurrency: jobQueueCfg.concurrency || 5,
    });
    logger.info('Job queue initialized', {
      dbPath: jobQueueCfg.db_path || './data/jobs.db',
      concurrency: jobQueueCfg.concurrency || 5,
    });

    // Mount job queue API routes
    app.use('/api', jobsRouter);
  } catch (err) {
    logger.warn('Jobs module disabled due to import error', { error: err.message });
  }
} else {
  logger.info('Jobs subsystem disabled via JOBS_DISABLED=true');
}

// Metrics middleware (track all /api requests)
app.use('/api/', (req, res, next) => {
  const end = metrics.latency.startTimer({ 
    route: req.path, 
    method: req.method 
  });
  
  res.on('finish', () => {
    end();
    // Don't increment request counter here - do it in specific handlers
  });
  
  next();
});

// ───────────────────────────────────────────────────────────────────────────────
// Tool definícia pre Chat Completions: generické volanie backendu
// ───────────────────────────────────────────────────────────────────────────────
function buildCallToolDef() {
  return [{
    type: 'function',
    function: {
      name: 'call_tool',
      description: 'Zavolaj backend nástroj: { plugin, instance, op, args }. "plugin" je typ (napr. openhab/openwrt/notes), "instance" je ID plugin inštancie, "op" je názov operácie (napr. hab_get_item).',
      parameters: {
        type: 'object',
        properties: {
          plugin: { type: 'string', description: 'Typ pluginu (openhab | openwrt | notes | ...).' },
          instance: { type: 'string', description: 'ID inštancie pluginu (napr. oh_home, owrt_main, ...).' },
          op: { type: 'string', description: 'Názov operácie definovanej v ops.get/ops.set príslušnej inštancie.' },
          args: { type: 'object', description: 'Parametre pre operáciu (voľiteľné).' }
        },
        required: ['plugin', 'instance', 'op']
      }
    }
  }];
}

// ───────────────────────────────────────────────────────────────────────────────
// Execute with profile stack (capability-based routing)
// ───────────────────────────────────────────────────────────────────────────────
async function runWithProfiles({ userInput, instances, profileStack, actor, role, ip, confirmed }) {
  logger.debug('Running with profiles', {
    hasProfileStack: !!profileStack,
    primaryProfile: profileStack?.primary?.id,
    globalProfile: profileStack?.global?.id,
    instances,
    actor,
    role,
    confirmed
  });
  
  // Validation: profileStack is required
  if (!profileStack || Object.keys(profileStack).length === 0) {
    throw new Error('[runWithProfiles] profileStack is required');
  }
  
  // Register required instances + global_notes
  const instancesToRegister = new Set([...(instances || []), 'global_notes']);
  await initDispatcher(cfg, { onlyInstances: instancesToRegister });

  // System prompt from profileStack
  logger.debug('Building prompt from profile stack');
  const system = buildPromptFromProfileStack(cfg, profileStack, instances);

  // Build memory fragment if enabled
  let memoryFragment = '';
  const primaryProfileId = profileStack?.primary?.id;
  
  if (cfg.memory?.enabled && actor && primaryProfileId) {
    try {
      console.log(`🧠 [MEMORY] Building memory fragment for ${actor}/${primaryProfileId}`);
      memoryFragment = await buildProfileMemoryFragment(actor, primaryProfileId, userInput, cfg);
      if (memoryFragment) {
        console.log(`🧠 [MEMORY] Memory fragment added (${memoryFragment.length} chars)`);
      }
    } catch (error) {
      console.warn(`[MEMORY] Failed to build memory fragment:`, error.message);
    }
  }

  const messages = [
    { role: 'system', content: system + (memoryFragment ? '\n\n' + memoryFragment : '') },
    { role: 'user', content: userInput }
  ];
  const tools = buildCallToolDef();

  // FORCE tool calling pre Notes queries
  const needsToolCall = userInput.toLowerCase().includes('poznám') || 
                        userInput.toLowerCase().includes('note') ||
                        userInput.toLowerCase().includes('zoznam');
  
  // Multi-turn tool execution loop
  // Keep calling tools until AI returns final answer (no more tool calls)
  const maxIterations = 10; // Safety limit to prevent infinite loops
  let iteration = 0;
  let finalAnswer = null;
  
  while (iteration < maxIterations) {
    iteration++;
    console.log(`\n🔄 [TOOL LOOP] Iteration ${iteration}/${maxIterations}`);
    
    // Call AI with current message history
    const response = await openai.chat.completions.create({
      model,
      messages,
      tools,
      tool_choice: (iteration === 1 && needsToolCall) ? 'required' : 'auto',
      temperature: serverCfg.temperature ?? 0.2
    });
    
    const message = response.choices?.[0]?.message;
    if (!message) {
      console.log(`⚠️  [TOOL LOOP] No message from AI, stopping`);
      break;
    }
    
    messages.push(message);
    
    // Check if AI returned tool calls
    const calls = message.tool_calls || [];
    
    if (calls.length === 0) {
      // No more tool calls - AI has final answer
      console.log(`✅ [TOOL LOOP] AI finished (no more tool calls), returning final answer`);
      finalAnswer = message.content || '';
      break;
    }
    
    // Execute tool calls
    console.log(`🔧 [TOOL CALLS] AI made ${calls.length} tool call(s):`);
    for (const tc of calls) {
      if (tc.type !== 'function' || tc.function?.name !== 'call_tool') continue;
      let args = {};
      try { args = JSON.parse(tc.function.arguments || '{}'); } catch {}
      
      console.log(`  📞 call_tool(plugin="${args.plugin}", instance="${args.instance}", op="${args.op}", args=${JSON.stringify(args.args || {})})`);
      
      // Resolve capability ID from operation name (for ABAC policy evaluation)
      // The operation name (e.g., "notes_search") needs to be mapped to capability ID (e.g., "notes.search")
      let capabilityId = args.capability; // Use if already provided
      if (!capabilityId && args.instance && args.op) {
        try {
          const REGISTRY = (/** @type {any} */ (global)).REGISTRY || {};
          const adapter = REGISTRY[args.instance];
          if (adapter?.adapter?.getCapabilities) {
            const caps = await adapter.adapter.getCapabilities(adapter.config);
            const matching = caps.find(c => c.operation === args.op);
            if (matching) {
              capabilityId = matching.id;
              console.log(`  🔍 Resolved capability: ${args.op} → ${capabilityId}`);
            }
          }
        } catch (err) {
          console.warn(`  ⚠️  Failed to resolve capability for op=${args.op}:`, err.message);
        }
      }
      
      // Inject actor context (role, ip, confirmed, capability) into tool call args
      const argsWithContext = {
        ...args,
        actor: actor,
        role: role,
        confirmed: confirmed === true,
        ip: ip,
        capability: capabilityId // Pass resolved capability to dispatcher for ABAC
      };
      
      const out = await dispatchToolCall(argsWithContext, cfg);
      
      if (out.ok) {
        console.log(`  ✅ Result: OK`);
      } else {
        console.log(`  ❌ Result: ERROR - ${out.error}`);
        if (out.hint) console.log(`     💡 Hint: ${out.hint}`);
      }
      
      messages.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify(out) });
    }
    
    // Continue loop - AI will process tool results and either call more tools or return final answer
  }
  
  // Safety check: reached max iterations
  if (iteration >= maxIterations) {
    console.log(`⚠️  [TOOL LOOP] Reached max iterations (${maxIterations}), stopping`);
    return finalAnswer || 'Dosiahli sme maximálny počet pokusov. Prosím skúste otázku preformulovať.';
  }
  
  // Model nepoužil tools na prvom kole - pre Notes operácie to je chyba
  if (iteration === 1 && needsToolCall && !finalAnswer) {
    return 'Chyba: Model nepoužil potrebné nástroje pre zobrazenie poznámok. Skúste znova.';
  }
  
  // Save event to memory if enabled and we have a successful result
  if (cfg.memory?.enabled && actor && primaryProfileId && finalAnswer) {
    try {
      // Create compact event description
      const eventText = `Q: ${userInput.substring(0, 100)}${userInput.length > 100 ? '...' : ''} | A: ${finalAnswer.substring(0, 150)}${finalAnswer.length > 150 ? '...' : ''}`;
      
      console.log(`🧠 [MEMORY] Saving event for ${actor}/${primaryProfileId}`);
      await memoryStore.appendEvent({
        actor,
        profileId: primaryProfileId,
        text: eventText,
        cfg
      });
      
      // Check if summarization is needed
      await summarizeIfNeeded({
        actor,
        profileId: primaryProfileId,
        cfg,
        store: memoryStore
      });
    } catch (error) {
      console.warn(`[MEMORY] Failed to save event:`, error.message);
    }
  }
  
  return finalAnswer || '';
}

// ───────────────────────────────────────────────────────────────────────────────
// Overlay Commands
// ───────────────────────────────────────────────────────────────────────────────

/**
 * Parse natural language overlay commands
 * @param {string} input - User input text
 * @param {string} actor - User actor/ID
 * @param {Object} cfg - Configuration
 * @param {Object} notesPlugin - Notes plugin
 * @returns {Promise<Object|null>} Command result or null
 */
async function parseOverlayCommand(input, actor, cfg, notesPlugin) {
  if (!input || !actor || !notesPlugin) return null;
  
  const inputLower = input.toLowerCase();
  
  // Import overlay functions
  const { 
    activateOverlay, 
    deactivateOverlay, 
    clearOverlays, 
    getActiveOverlays 
  } = await import('./core/router/profile-resolver.mjs');
  
  // "overlay help"
  if (/\boverlay\s+help\b/i.test(input)) {
    return {
      action: 'help',
      message: `**Overlay Profile Commands:**
- \`overlay on <id>\` - Activate overlay (e.g., "overlay on wifi help")
- \`overlay off <id>\` - Deactivate overlay (e.g., "overlay off wifi help")
- \`overlay clear\` - Clear all active overlays
- \`overlay list\` - Show active overlays

Overlays are contextual prompt layers that auto-activate based on keywords and expire after TTL.`
    };
  }
  
  // "overlay list"
  if (/\boverlay\s+list\b/i.test(input)) {
    const active = await getActiveOverlays(actor, notesPlugin);
    if (active.length === 0) {
      return {
        action: 'list',
        message: 'Žiadne aktívne overlay profily.'
      };
    }
    
    const list = active.map(item => {
      const elapsed = Math.floor((Date.now() - item.startedAt) / 1000);
      const remaining = Math.max(0, item.ttl - elapsed);
      return `- **${item.id}** (zostáva: ${remaining}s)`;
    }).join('\n');
    
    return {
      action: 'list',
      message: `**Aktívne overlay profily:**\n${list}`
    };
  }
  
  // "overlay on <id|alias>"
  const onMatch = input.match(/\boverlay\s+on\s+([a-z0-9_-]+(?:\s+[a-z0-9_-]+)*)/i);
  if (onMatch) {
    const idOrAlias = onMatch[1].trim();
    const success = await activateOverlay(actor, idOrAlias, cfg, notesPlugin);
    
    if (success) {
      return {
        action: 'activate',
        message: `✅ Overlay profil "${idOrAlias}" aktivovaný.`
      };
    } else {
      return {
        action: 'error',
        message: `❌ Neznámy overlay profil: "${idOrAlias}". Použite \`overlay help\` pre zoznam príkazov.`
      };
    }
  }
  
  // "overlay off <id|alias>"
  const offMatch = input.match(/\boverlay\s+off\s+([a-z0-9_-]+(?:\s+[a-z0-9_-]+)*)/i);
  if (offMatch) {
    const idOrAlias = offMatch[1].trim();
    const success = await deactivateOverlay(actor, idOrAlias, cfg, notesPlugin);
    
    if (success) {
      return {
        action: 'deactivate',
        message: `✅ Overlay profil "${idOrAlias}" deaktivovaný.`
      };
    } else {
      return {
        action: 'error',
        message: `❌ Overlay profil "${idOrAlias}" nie je aktívny alebo neexistuje.`
      };
    }
  }
  
  // "overlay clear"
  if (/\boverlay\s+clear\b/i.test(input)) {
    const count = await clearOverlays(actor, notesPlugin);
    return {
      action: 'clear',
      message: count > 0 
        ? `✅ Vymazaných ${count} overlay profilov.` 
        : 'Žiadne aktívne overlay profily na vymazanie.'
    };
  }
  
  return null;
}

// ───────────────────────────────────────────────────────────────────────────────
// Orchestration: capability-based routing with profiles
// ───────────────────────────────────────────────────────────────────────────────
async function orchestrate(userInput, req, confirmed = false) {
  logger.info('Orchestrate started', { input: redactUserInput(userInput), confirmed });
  
  let actor = resolveActor(req);
  logger.debug('Resolved actor', { actor });
  
  // Get global_notes plugin for domain caching
  await initDispatcher(cfg, { onlyInstances: ['global_notes'] });
  const notesReg = global.REGISTRY?.['global_notes'];
  
  // Create operations wrapper for notes plugin
  const notesPlugin = notesReg ? {
    operations: {
      note_get: async (args) => {
        return await notesReg.adapter.handle({
          instanceId: notesReg.id,
          instancePath: notesReg.path,
          instanceConfig: notesReg.config,
          op: 'note_get',
          args,
          globalCfg: cfg
        });
      },
      note_set: async (args) => {
        return await notesReg.adapter.handle({
          instanceId: notesReg.id,
          instancePath: notesReg.path,
          instanceConfig: notesReg.config,
          op: 'note_set',
          args,
          globalCfg: cfg
        });
      }
    }
  } : null;
  
  // Multi-tier authentication:
  // 1. Cookie-based (already in actor from resolveActor)
  // 2. IP-based SSO (fallback if no cookie)
  // 3. Manual login (if no IP mapping exists)
  
  const clientIp = req.ip || req.socket?.remoteAddress;
  const hasCookie = parseCookie(req.headers?.cookie || '')['user_id'];
  
  // Only use IP-SSO if no cookie is set
  if (!hasCookie && (actor === 'unknown' || actor.includes(':'))) {
    const ipBasedUser = await resolveUserFromIP(clientIp, cfg.auth, notesPlugin);
    if (ipBasedUser) {
      console.log(`🔐 [IP-SSO] Resolved user from IP ${clientIp}: ${ipBasedUser} (no cookie)`);
      actor = ipBasedUser;
    } else {
      console.log(`⚠️  [IP-SSO] No mapping for IP ${clientIp} - user must login manually`);
    }
  } else if (hasCookie) {
    console.log(`🍪 [AUTH] Using cookie-based auth: ${actor}`);
  }
  
  console.log(`👤 [ORCHESTRATE] Final actor: ${actor}`);
  
  // Resolve user role from auth config
  const role = await resolveUserRole({ actor, req, notesPlugin }, cfg.auth);
  console.log(`🔐 [ORCHESTRATE] Resolved role: ${role}`);
  
  // Check for overlay commands before planning
  const overlayCommandResult = await parseOverlayCommand(userInput, actor, cfg, notesPlugin);
  if (overlayCommandResult) {
    logger.debug('Overlay command processed', { message: overlayCommandResult.message });
    return { action: 'answer', message: overlayCommandResult.message };
  }
  
  // Use Planner (capability-based routing)
  logger.debug('Starting capability-based planning');
  const planResult = await plan({ 
    text: userInput, 
    user: actor, 
    context: { cfg, role, notesPlugin }, 
    cfg 
  });
  
  logger.debug('Plan result', { 
    action: planResult.action,
    adapter: planResult.selectedAdapterId,
    profile: planResult.selectedProfile
  });
  
  // Handle Planner actions
  switch (planResult.action) {
    case 'execute': {
      const { selectedAdapterId, selectedProfile, capability } = planResult;
      console.log(`✅ [ORCHESTRATE] Execute: adapter=${selectedAdapterId}, profile=${selectedProfile}, cap=${capability?.id}`);
        
        // Save profile choice for learning
        if (selectedProfile && actor) {
          await saveLastProfile(actor, selectedProfile, cfg, notesPlugin);
        }
        
        const instances = [selectedAdapterId];
        
        // Get profileStack from plan result
        const profileStack = planResult.selectedCandidate?.profileStack || planResult.profileStack;
        
        logger.debug('Executing with profile stack', {
          hasProfileStack: !!profileStack,
          primaryProfile: profileStack?.primary?.id,
          actor
        });
        
        const reply = await runWithProfiles({ 
          userInput, 
          instances, 
          profileStack,
          actor,
          role,
          ip: req.ip,
          confirmed
        });
        
        logger.info('Request completed', { replyLength: reply?.length || 0 });
        return reply || '';
      }
      
      case 'forbidden': {
        const { requiredCapability, user: usr } = planResult;
        console.log(`� [ORCHESTRATE] Forbidden: cap=${requiredCapability?.id}, role=${usr.role}`);
        return `Nemáš oprávnenie na túto akciu (${requiredCapability?.id}). Tvoja rola: ${usr.role}`;
      }
      
      case 'no_capability': {
        const { detectedCapability } = planResult;
        const capId = detectedCapability?.id || 'neznáma schopnosť';
        console.log(`❌ [ORCHESTRATE] No capability: ${capId}`);
        return `Žiadny dostupný adaptér pre požadovanú schopnosť: ${capId}`;
      }
      
      case 'clarify': {
        const { message, suggestions } = planResult;
        console.log(`❓ [ORCHESTRATE] Clarify: zero candidates, asking for clarification`);
        
        // Build friendly message with suggestions
        const suggestionText = suggestions && suggestions.length > 0
          ? '\n\nNávrhy:\n' + suggestions.map(s => `• ${s.text}`).join('\n')
          : '';
        
        return (message || 'S čím chceš pomôcť?') + suggestionText;
      }
      
      case 'answer': {
        // Smalltalk/direct answer
        const { message } = planResult;
        console.log(`💬 [ORCHESTRATE] Answer (smalltalk): ${message?.substring(0, 50)}...`);
        return message || 'Ahoj!';
      }
      
      case 'disambiguate': {
        const { options, reason } = planResult;
        
        // Build friendly message with labels
        const optionLabels = options.slice(0, 3).map(opt => {
          const label = opt.label || getAdapterLabel(opt.adapterId, cfg);
          const confidence = Math.round(opt.confidence * 100);
          return `${label} (${confidence}%)`;
        }).join(', ');
        
        console.log(`❓ [ORCHESTRATE] Disambiguation: ${optionLabels}`);
        
        // Auto-select first option (no user interaction in API mode)
        const firstAdapter = options[0]?.adapterId;
        if (firstAdapter) {
          const instances = [firstAdapter];
          const profileStack = planResult.profileStack;
          
          const reply = await runWithProfiles({ 
            userInput, 
            instances, 
            profileStack,
            actor,
            role,
            ip: req.ip,
            confirmed
          });
          
          logger.info('Disambiguation auto-selected', { 
            adapter: firstAdapter,
            replyLength: reply?.length || 0 
          });
          return reply || '';
        }
        
        // Use reason from planResult (includes labels) or build fallback message
        return reason || `Môže ísť o viac možností: ${optionLabels}. Ktorú si myslíš?`;
      }
      
      default:
        console.error(`[orchestrate] Unknown planner action: ${planResult.action}`);
        return 'Nepodarilo sa spracovať požiadavku. Skús to prosím inak.';
    }
}

// ───────────────────────────────────────────────────────────────────────────────
// API
// ───────────────────────────────────────────────────────────────────────────────
app.post(['/api/command', '/assistant/api/command', '/api/assistant', '/assistant/api/assistant'], async (req, res) => {
  // Declare actor in outer scope so it's available in catch block
  let actor = 'unknown';
  
  try {
    const input = req.body?.input;
    if (!input || typeof input !== 'string') return res.status(400).json({ error: 'input.required' });
    
    // Extract confirmed flag from request body (boolean, defaults to false)
    const confirmed = req.body?.confirmed === true;
    
    // Log request info including user/role details
    actor = req.headers['x-user-id'] 
      || req.cookies?.user_id 
      || req.headers['x-device-id']
      || req.ip 
      || req.socket?.remoteAddress 
      || 'unknown';
    const startTime = Date.now();
    
    logger.info('Incoming request', {
      correlationId: req.correlationId,
      path: req.path,
      method: req.method,
      actor,
      ip: req.ip || req.socket?.remoteAddress || 'unknown',
      input_preview: redactUserInput(input).substring(0, 100),
      confirmed
    });
    
    const reply = await orchestrate(input, req, confirmed);
    const durationMs = Date.now() - startTime;
    
    // Apply TTS audio hints if text contains technical content
    const ttsConfig = cfg?.tts || {};
    let ttsReply = reply;
    
    if (reply && hasTechnicalContent(reply)) {
      ttsReply = audioHints(reply, {
        ipMode: ttsConfig.ip_mode || 'last',
        macMode: ttsConfig.mac_mode || 'mute',
        useSSML: ttsConfig.ssml || false,
        replacements: ttsConfig.replacements || {}
      });
    }
    
    // Track successful request
    metrics.requests.inc({ action: 'command', adapter: 'orchestrate' });
    
    logger.info('Request completed', {
      correlationId: req.correlationId,
      path: req.path,
      method: req.method,
      actor,
      status: 200,
      duration_ms: durationMs,
      reply_length: reply?.length || 0,
      tts_applied: ttsReply !== reply
    });
    
    return res.json({ 
      status: 'completed', 
      reply,           // Original reply (for display)
      tts: ttsReply    // TTS-optimized version (for speech)
    });
  } catch (e) {
    // Track error
    metrics.errors.inc({ type: e.name || 'UnknownError' });
    
    // Handle NeedConfirmation error (HTTP 409)
    if (e.code === 'ERR_NEED_CONFIRMATION') {
      logger.warn('Confirmation required', {
        path: req.path,
        method: req.method,
        actor,
        capability: e.details?.capability,
        requestId: e.details?.requestId,
        status: 409
      });
      
      return res.status(409).json({
        ok: false,
        need_confirm: true,
        capability: e.details?.capability,
        requestId: e.details?.requestId,
        reason: 'need_confirm',
        message: e.message,
        details: e.details
      });
    }
    
    logger.error('Request failed', {
      path: req.path,
      method: req.method,
      actor,
      status: 500,
      error: e.message || String(e)
    });
    
    return res.status(500).json({ error: String(e.message || e) });
  }
});

// ───────────────────────────────────────────────────────────────────────────────
// CONFIRM - Two-step confirmation endpoint (POST /api/assistant/confirm)
// ───────────────────────────────────────────────────────────────────────────────
app.post(['/api/assistant/confirm', '/assistant/api/assistant/confirm'], async (req, res) => {
  const startTime = Date.now();
  let actor = 'unknown';
  
  try {
    const { requestId } = req.body || {};
    
    if (!requestId || typeof requestId !== 'string') {
      return res.status(400).json({ 
        ok: false, 
        error: 'requestId.required',
        message: 'Missing or invalid requestId in request body'
      });
    }
    
    // Resolve actor
    actor = resolveActor(req);
    
    logger.info('Confirm request received', {
      path: req.path,
      method: req.method,
      actor,
      requestId,
      ip: req.ip || req.socket?.remoteAddress || 'unknown'
    });
    
    // Retrieve pending confirmation
    const pending = getPending(requestId);
    
    if (!pending) {
      logger.warn('Pending confirmation not found or expired', {
        requestId,
        actor
      });
      
      return res.status(404).json({
        ok: false,
        error: 'expired',
        message: 'Confirmation request expired or not found. Please retry the original operation.'
      });
    }
    
    // Verify actor matches (security check)
    if (pending.ctx?.actor && pending.ctx.actor !== actor) {
      logger.warn('Actor mismatch in confirmation', {
        requestId,
        expectedActor: pending.ctx.actor,
        actualActor: actor
      });
      
      return res.status(403).json({
        ok: false,
        error: 'actor_mismatch',
        message: 'Confirmation request belongs to a different user'
      });
    }
    
    // Re-dispatch with confirmed=true
    logger.debug('Re-dispatching with confirmation', {
      requestId,
      capability: pending.capability,
      actor
    });
    
    const argsWithConfirmed = {
      ...pending.args,
      actor: pending.ctx?.actor || actor,
      role: pending.ctx?.role,
      ip: pending.ctx?.ip || req.ip,
      confirmed: true,
      correlationId: pending.correlationId || requestId
    };
    
    const result = await dispatchToolCall(argsWithConfirmed, cfg);
    
    // Delete pending entry on success
    deletePending(requestId);
    
    const durationMs = Date.now() - startTime;
    
    logger.info('Confirmation completed', {
      requestId,
      capability: pending.capability,
      actor,
      durationMs,
      status: 200
    });
    
    return res.status(200).json({
      ok: true,
      status: 'completed',
      result,
      capability: pending.capability
    });
    
  } catch (e) {
    metrics.errors.inc({ type: e.name || 'UnknownError' });
    
    logger.error('Confirmation failed', {
      path: req.path,
      method: req.method,
      actor,
      status: 500,
      error: e.message || String(e)
    });
    
    return res.status(500).json({ 
      ok: false,
      error: String(e.message || e) 
    });
  }
});

// ───────────────────────────────────────────────────────────────────────────────
// WHO AM I - Get current user info
// ───────────────────────────────────────────────────────────────────────────────
app.get(['/api/whoami', '/assistant/api/whoami'], async (req, res) => {
  try {
    // Get global_notes plugin
    await initDispatcher(cfg, { onlyInstances: ['global_notes'] });
    const notesReg = global.REGISTRY?.['global_notes'];
    
    const notesPlugin = notesReg ? {
      operations: {
        note_get: async (args) => {
          return await notesReg.adapter.handle({
            instanceId: notesReg.id,
            instancePath: notesReg.path,
            instanceConfig: notesReg.config,
            op: 'note_get',
            args,
            globalCfg: cfg
          });
        }
      }
    } : null;
    
    // Resolve actor (cookie first, then IP)
    let actor = resolveActor(req);
    const clientIp = req.ip || req.socket?.remoteAddress;
    const hasCookie = parseCookie(req.headers?.cookie || '')['user_id'];
    
    let authMethod = 'unknown';
    
    // Multi-tier resolution
    if (hasCookie) {
      authMethod = 'cookie';
    } else if (actor === 'unknown' || actor.includes(':')) {
      const ipBasedUser = await resolveUserFromIP(clientIp, cfg.auth, notesPlugin);
      if (ipBasedUser) {
        actor = ipBasedUser;
        authMethod = 'ip-sso';
      }
    }
    
    // Resolve role
    const role = await resolveUserRole({ actor, req, notesPlugin }, cfg.auth);
    
    // Get active overlays
    const { getActiveOverlays } = await import('./core/router/profile-resolver.mjs');
    const activeOverlays = await getActiveOverlays(actor, notesPlugin);
    
    // Enrich with TTL remaining
    const now = Date.now();
    const overlaysWithTTL = activeOverlays.map(item => {
      const elapsed = Math.floor((now - item.startedAt) / 1000);
      const remaining = Math.max(0, item.ttl - elapsed);
      return {
        id: item.id,
        scope: item.scope,
        ttlRemaining: remaining,
        startedAt: new Date(item.startedAt).toISOString()
      };
    });
    
    return res.json({
      user: actor,
      role: role,
      ip: clientIp,
      authMethod: authMethod,
      requiresLogin: authMethod === 'unknown',
      activeOverlays: overlaysWithTTL
    });
  } catch (e) {
    logger.error('whoami endpoint failed', {
      path: req.path,
      status: 500,
      error: e.message || String(e)
    });
    return res.status(500).json({ error: String(e.message || e) });
  }
});

// ───────────────────────────────────────────────────────────────────────────────
// MEMORY API - Get, delete, and manage profile memory
// ───────────────────────────────────────────────────────────────────────────────

// GET /api/memory - Retrieve memory summary and recent events for a profile
app.get(['/api/memory', '/assistant/api/memory'], async (req, res) => {
  try {
    const { profile, actor: queryActor, limit } = req.query;
    
    // Resolve actor (from query or current session)
    let actor = queryActor || resolveActor(req);
    
    if (!profile) {
      return res.status(400).json({ error: 'profile parameter is required' });
    }
    
    if (!cfg.memory?.enabled) {
      return res.status(503).json({ error: 'Memory system is disabled' });
    }
    
    // Fetch summary and recent events
    const [summary, events, count] = await Promise.all([
      memoryStore.getSummary({ actor, profileId: profile, cfg }),
      memoryStore.getRecents({ actor, profileId: profile, limit: parseInt(limit) || 10, cfg }),
      memoryStore.countEvents({ actor, profileId: profile, cfg })
    ]);
    
    return res.json({
      actor,
      profile,
      summary: summary || null,
      events: events || [],
      totalEvents: count
    });
  } catch (e) {
    logger.error('memory GET endpoint failed', {
      path: req.path,
      status: 500,
      error: e.message || String(e)
    });
    return res.status(500).json({ error: String(e.message || e) });
  }
});

// DELETE /api/memory - Clear all events for a profile
app.delete(['/api/memory', '/assistant/api/memory'], async (req, res) => {
  try {
    const { profile, actor: queryActor } = req.query;
    
    // Resolve actor (from query or current session)
    let actor = queryActor || resolveActor(req);
    
    if (!profile) {
      return res.status(400).json({ error: 'profile parameter is required' });
    }
    
    if (!cfg.memory?.enabled) {
      return res.status(503).json({ error: 'Memory system is disabled' });
    }
    
    // Clear all events
    const result = await memoryStore.clearEvents({ actor, profileId: profile, cfg });
    
    return res.json({
      actor,
      profile,
      deleted: result.deleted,
      message: `Cleared ${result.deleted} events for ${actor}/${profile}`
    });
  } catch (e) {
    logger.error('memory DELETE endpoint failed', {
      path: req.path,
      status: 500,
      error: e.message || String(e)
    });
    return res.status(500).json({ error: String(e.message || e) });
  }
});

// POST /api/memory/summarize - Manually trigger summarization
app.post(['/api/memory/summarize', '/assistant/api/memory/summarize'], async (req, res) => {
  try {
    const { profile, actor: queryActor } = req.query;
    
    // Resolve actor (from query or current session)
    let actor = queryActor || resolveActor(req);
    
    if (!profile) {
      return res.status(400).json({ error: 'profile parameter is required' });
    }
    
    if (!cfg.memory?.enabled) {
      return res.status(503).json({ error: 'Memory system is disabled' });
    }
    
    // Trigger summarization
    const result = await summarizeIfNeeded({
      actor,
      profileId: profile,
      cfg,
      store: memoryStore
    });
    
    if (!result) {
      return res.json({
        actor,
        profile,
        message: 'Not enough events to summarize',
        summarized: false
      });
    }
    
    return res.json({
      actor,
      profile,
      summarized: true,
      eventsProcessed: result.eventsProcessed,
      eventsPruned: result.eventsPruned,
      eventsKept: result.eventsKept,
      summaryLength: result.summaryLength
    });
  } catch (e) {
    logger.error('memory summarize endpoint failed', {
      path: req.path,
      status: 500,
      error: e.message || String(e)
    });
    return res.status(500).json({ error: String(e.message || e) });
  }
});

app.get('/healthz', (req, res) => {
  const health = {
    ok: true,
    timestamp: Date.now(),
    mode: 'chat-completions',
    vector_db: { ok: false, error: 'Not checked' }
  };
  
  try {
    // Check vector DB health if notes plugin is initialized
    const notesReg = global.REGISTRY?.['global_notes'];
    if (notesReg?.adapter?.vectorDb) {
      health.vector_db = vectorHealthCheck(notesReg.adapter.vectorDb);
    } else {
      health.vector_db = { ok: false, error: 'Notes plugin not initialized or no vectorDb' };
    }
  } catch (err) {
    health.vector_db = { ok: false, error: String(err.message || err) };
  }
  
  // Overall health is OK if server is running (vector DB is optional subsystem)
  // Only return 503 if critical failure (none currently)
  health.ok = true;
  
  const status = health.ok ? 200 : 503;
  
  logger.info('Health check', {
    path: req.path,
    status,
    vector_db_ok: health.vector_db.ok
  });
  
  return res.status(status).json(health);
});

// ═══════════════════════════════════════════════════════════════════════════════
// Readiness check (for load balancers)
// ═══════════════════════════════════════════════════════════════════════════════
app.get('/readyz', (req, res) => {
  if (!isReady) {
    return res.status(503).json({
      ok: false,
      reason: 'System still initializing (configs, plugins, memory)',
      timestamp: Date.now()
    });
  }
  
  // System is ready for traffic
  res.json({
    ok: true,
    timestamp: Date.now()
  });
});

app.get('/metrics', async (req, res) => {
  try {
    // If prom-client is enabled, use it
    if (promClient) {
      const metricsText = await promClient.default.register.metrics();
      res.set('Content-Type', promClient.default.register.contentType);
      return res.send(metricsText);
    }
    
    // Otherwise use custom metrics exporter
    // Update adapter count gauge
    const adapterCount = Object.keys(global.REGISTRY || {}).length;
    metrics.adapters.set({ type: 'all' }, adapterCount);
    
    // Update rate limiter stats (with optional anonymization)
    const rateLimiterStats = actorRateLimiter.getStats();
    for (const bucket of rateLimiterStats.buckets) {
      metrics.rateLimitTokens.set({ actor: anonymize(bucket.actorId) }, bucket.tokens);
    }
    
    const metricsText = collectMetrics();
    res.set('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.send(metricsText);
    
    logger.debug('Metrics exported', {
      path: req.path,
      adapters: adapterCount,
      actors: rateLimiterStats.actorCount
    });
  } catch (err) {
    logger.error('Metrics collection failed', {
      path: req.path,
      status: 500,
      error: err.message || String(err)
    });
    res.status(500).send('Error collecting metrics');
  }
});

app.get('/', (_req, res) => res.redirect('/assistant/'));

// ───────────────────────────────────────────────────────────────────────────────
// Error Handlers (MUST be after all routes)
// ───────────────────────────────────────────────────────────────────────────────
import { errorHandler, notFoundHandler } from './core/errors/middleware.mjs';

// 404 handler for unmatched routes
app.use(notFoundHandler);

// Centralized error handler
app.use(errorHandler);

// ───────────────────────────────────────────────────────────────────────────────
// Mark system as ready AFTER all routes registered
isReady = true;
console.log('✅ System ready for traffic');

const port = Number(process.env.PORT || 7777);
const server = app.listen(port, () => console.log(`Server beží na http://localhost:${port}  model=${model}`));

// Periodic garbage collection for pending confirmations (every 30 seconds)
const gcInterval = setInterval(() => {
  gcPendingStore();
}, 30_000);

function shutdown() { 
  console.log('🛑 Shutting down gracefully...');
  clearInterval(gcInterval);
  try {
    if (typeof shutdownJobQueue === 'function') shutdownJobQueue();
  } catch {}
  try { 
    server.close(() => {
      console.log('✅ Server closed');
      process.exit(0);
    }); 
  } catch { 
    process.exit(0); 
  } 
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

export default app;
