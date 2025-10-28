// src/server.mjs
import 'dotenv/config';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import OpenAI from 'openai';

import { loadConfig } from './core/loader.mjs';
import { initDispatcher, dispatchToolCall, dispatchViaPlan } from './core/exec/dispatcher.mjs';
import { pickDomains, saveDomainChoice } from './core/router/domain-router.mjs';
import { pickInstancesForDomain } from './core/router/instance-router.mjs';
import { buildPromptForDomain, buildPromptFromProfileStack, getPromptForPlan } from './core/prompt/prompt-builder.mjs';
import { route as newRoute } from './router/route.mjs';
import { plan, getAdapterLabel } from './core/router/planner.mjs';
import { saveLastProfile } from './core/router/profile-resolver.mjs';
import { embeddingService } from './core/embedding/embedding-service.mjs';
import { resolveUserRole } from './core/auth/role-resolver.mjs';
import { resolveUserFromIP } from './core/auth/ip-to-user-mapping.mjs';
import { redactUserInput } from './core/telemetry/redact.mjs';
import { RateLimiter, rateLimitMiddleware } from './core/http/rate-limit.mjs';
import { healthCheck as vectorHealthCheck } from './core/vector/vector-store.mjs';
import { metrics, collectMetrics } from './core/telemetry/metrics.mjs';
import { logger } from './core/telemetry/logger.mjs';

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
  './prompts/system_prompt.md',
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
const cfg = loadConfig();
const serverCfg = cfg.server || {};
const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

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

// Initialize per-actor rate limiter
const rateLimiterCfg = cfg.rate_limit || {};
const actorRateLimiter = new RateLimiter({
  capacity: rateLimiterCfg.capacity || 20,
  refillRate: rateLimiterCfg.refill_rate || 2,
  refillInterval: rateLimiterCfg.refill_interval || 1000
});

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

// CORS (ak chceš striktne povoliť len pár originov)
const allow = Array.isArray(serverCfg.cors_allow_origins) ? serverCfg.cors_allow_origins : [];
app.use(cors({
  origin: (origin, cb) => {
    if (!origin || !allow.length || allow.includes(origin)) return cb(null, true);
    return cb(new Error('CORS blocked'), false);
  }
}));

app.use(compression());
app.use(morgan('dev'));
app.use(express.json({ limit: '1mb' }));

// statika PWA
app.use('/assistant', express.static('public', { index: 'index.html', etag: true, maxAge: '1h' }));

// limitovanie API
const rpm = Number.isFinite(serverCfg.rate_limit_per_min) ? serverCfg.rate_limit_per_min : 60;
app.use('/api/', rateLimit({ windowMs: 60 * 1000, max: rpm, standardHeaders: true, legacyHeaders: false }));
app.use('/api/', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

// Per-actor token bucket rate limiting (applied to all /api routes)
app.use('/api/', rateLimitMiddleware(actorRateLimiter, resolveActor));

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
// Chat pre 1 doménu (podľa vybraných inštancií) – nástroj: call_tool
// Supports both old (domainName) and new (profileStack) routing
// ───────────────────────────────────────────────────────────────────────────────
async function runOneDomain({ userInput, domainName, instances, profileStack }) {
  console.log(`[runOneDomain] Called with:`, {
    hasDomainName: !!domainName,
    hasProfileStack: !!profileStack,
    profileStackKeys: profileStack ? Object.keys(profileStack) : null,
    instances
  });
  
  // Determine which instances to register
  let instancesToRegister;
  
  if (profileStack && Object.keys(profileStack).length > 0) {
    // NEW: Use instances from profileStack (already includes the selected adapter)
    // ALWAYS include global_notes as a system-wide service
    instancesToRegister = new Set([...(instances || []), 'global_notes']);
  } else {
    // LEGACY: Get domain config to register ALL available instances for this domain
    const dcfg = (cfg.domains || []).find(x => x.name === domainName);
    const domainInstances = dcfg?.instances || [];
    instancesToRegister = new Set([...domainInstances, 'global_notes']);
  }
  
  // Register all required instances
  await initDispatcher(cfg, { onlyInstances: instancesToRegister });

  // System prompt: NEW (profileStack) or OLD (domainName)
  let system;
  if (profileStack && Object.keys(profileStack).length > 0) {
    console.log(`[runOneDomain] Using NEW profileStack-based prompt`);
    system = buildPromptFromProfileStack(cfg, profileStack, instances);
  } else {
    console.log(`[runOneDomain] Using LEGACY domain-based prompt for domain="${domainName}"`);
    // Fallback to old domain-based prompt (deprecated)
    system = buildPromptForDomain(cfg, domainName, instances);
  }

  const messages = [
    { role: 'system', content: system },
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
      const out = await dispatchToolCall(args, cfg);
      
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
  
  return finalAnswer || '';
}

// ───────────────────────────────────────────────────────────────────────────────
// Orchestrácia: výber domén (aj multi-target), výber inštancií, spustenie paralelne
// ───────────────────────────────────────────────────────────────────────────────
async function orchestrate(userInput, req) {
  console.log(`\n🎯 [ORCHESTRATE] User input: "${redactUserInput(userInput)}"`);
  let actor = resolveActor(req, cfg?.domains_router?.learning?.actor_resolution?.order);
  console.log(`👤 [ORCHESTRATE] Initial actor: ${actor}`);
  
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
  
  // Build context for new router
  const ctx = {
    actor,
    role,
    priors: {
      lastDomain: async (who) => {
        if (!cfg.domains_router?.learning?.enabled || !who) return null;
        const learning = cfg.domains_router.learning;
        const key = learning.notes?.key?.replace('${actor}', who) || `profile.${who}.last_domain`;
        try {
          if (notesPlugin?.operations?.notes_get) {
            const result = await notesPlugin.operations.notes_get({ key });
            return result?.value || null;
          }
        } catch (error) {
          console.warn('[orchestrate] Failed to load prior domain:', error.message);
        }
        return null;
      }
    },
    capabilities: {
      match: (domainObj, text) => {
        // Simple capability matching from domain config
        const caps = domainObj?.signals?.capabilities || {};
        const allow = Array.isArray(caps.allow) ? caps.allow : [];
        const deny = Array.isArray(caps.deny) ? caps.deny : [];
        const msg = String(text || '').toLowerCase();
        
        const includesAny = (arr) => arr.some(t => msg.includes(String(t || '').toLowerCase()));
        
        if (deny.length && includesAny(deny)) return 0;
        if (allow.length) return includesAny(allow) ? 1 : 0.5;
        return 1;
      }
    },
    semantic: {
      similarity: async (text, domainObj) => {
        const semanticConfig = cfg.domains_router?.semantic;
        if (!semanticConfig?.enabled || semanticConfig.provider !== 'local') {
          return 0;
        }
        
        try {
          const domainName = domainObj?.name ?? String(domainObj);
          
          // Generate embeddings
          const queryEmb = await embeddingService.generateQueryEmbedding(text, semanticConfig);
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
          console.warn('[orchestrate] Semantic similarity failed:', e.message);
          return 0;
        }
      }
    }
  };
  
  // Check feature flag for Planner routing
  const usePlannerRouting = cfg.features?.planner_routing !== false; // Default to true
  
  // Use new Planner (capability-based routing)
  let planResult;
  let usePlanner = usePlannerRouting;
  
  if (!usePlannerRouting) {
    console.warn('⚠️  [ORCHESTRATE] Feature flag "planner_routing" is disabled. Using legacy domain-router (DEPRECATED).');
    console.warn('⚠️  [ORCHESTRATE] Legacy routing will be removed in future versions. Please migrate to capability-based Planner.');
  }
  
  if (usePlannerRouting) {
    try {
      console.log('🔀 [ORCHESTRATE] Using capability-based Planner...');
      planResult = await plan({ text: userInput, user: actor, context: { cfg, role, notesPlugin }, cfg });
      console.log(`📂 [ORCHESTRATE] Planner result:`, JSON.stringify(planResult, null, 2));
    } catch (error) {
      console.error('[orchestrate] Planner failed, falling back to old router:', error);
      usePlanner = false;
    }
  }
  
  // Handle Planner actions or fallback to old router
  if (usePlanner && planResult) {
    switch (planResult.action) {
      case 'execute': {
        const { selectedAdapterId, selectedProfile, capability } = planResult;
        console.log(`✅ [ORCHESTRATE] Execute: adapter=${selectedAdapterId}, profile=${selectedProfile}, cap=${capability?.id}`);
        
        // Save profile choice for learning
        if (selectedProfile && actor) {
          await saveLastProfile(actor, selectedProfile, cfg, notesPlugin);
        }
        
        // No longer need domain mapping - profileStack has everything
        const instances = [selectedAdapterId];
        
        // profileStack is in selectedCandidate, not at top level of planResult
        const profileStack = planResult.selectedCandidate?.profileStack || planResult.profileStack;
        
        console.log(`[ORCHESTRATE] About to call runOneDomain with:`, {
          hasProfileStack: !!profileStack,
          profileStackKeys: profileStack ? Object.keys(profileStack) : null
        });
        
        // Use profileStack from planResult (domainName not needed anymore)
        const reply = await runOneDomain({ 
          userInput, 
          instances, 
          profileStack 
        });
        console.log(`✅ [ORCHESTRATE] Final reply (${reply?.length || 0} chars)`);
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
        
        // For now, auto-select first option
        const firstAdapter = options[0]?.adapterId;
        if (firstAdapter) {
          const adapterToDomain = {
            'oh_home': 'my-smarthome',
            'oh_cabin': 'my-smarthome',
            'kidsweb': 'my-intranet',
            'standardweb': 'my-intranet',
            'global_notes': 'general',
          };
          const domain = adapterToDomain[firstAdapter] || 'general';
          const instances = [firstAdapter];
          
          // Use profileStack from planResult
          const reply = await runOneDomain({ 
            userInput, 
            domainName: domain, 
            instances, 
            profileStack: planResult.profileStack 
          });
          console.log(`✅ [ORCHESTRATE] Final reply (disamb auto-select, ${reply?.length || 0} chars)`);
          return reply || '';
        }
        
        // Use reason from planResult (includes labels) or build fallback message
        return reason || `Môže ísť o viac možností: ${optionLabels}. Ktorú si myslíš?`;
      }
      
      default:
        console.warn(`[orchestrate] Unknown planner action: ${planResult.action}, falling back`);
        usePlanner = false;
    }
  }
  
  // FALLBACK: Use old router if Planner failed or returned unknown action
  if (!usePlanner) {
    if (!usePlannerRouting) {
      console.warn('⚠️  [ORCHESTRATE] Using legacy domain-router due to feature flag "planner_routing" = false');
    }
    console.log('🔄 [ORCHESTRATE] Fallback to old domain router...');
    let routerResult;
    try {
      routerResult = await newRoute(userInput, cfg, ctx);
      console.log(`📂 [ORCHESTRATE] Router result:`, JSON.stringify(routerResult, null, 2));
    } catch (error) {
      console.error('[orchestrate] New router failed, falling back to pickDomains:', error);
      let domains = await pickDomains(userInput, cfg, actor, notesPlugin);
      console.log(`📂 [ORCHESTRATE] Picked domain(s) (fallback): ${domains ? domains.map(d => d.name).join(', ') : 'null'}`);
      
      if (domains === null) {
        domains = [cfg.domains_router?.fallback_domain || 'general'];
      }
      if (!Array.isArray(domains)) {
        domains = [domains].filter(Boolean);
      }
      
      routerResult = { domain: domains[0] || 'general', score: 0, reason: 'fallback' };
    }
    
    // Handle disambiguation
    if (routerResult?.action === 'ask_user') {
      console.log('❓ [ORCHESTRATE] Disambiguation required');
      const fallbackDomain = routerResult.options?.[0] || cfg.domains_router?.fallback_domain || 'general';
      routerResult = { domain: fallbackDomain, score: 0, reason: 'disambiguation_auto_fallback' };
    }
    
    // Save domain choice for learning
    if (routerResult.domain && actor) {
      await saveDomainChoice(actor, routerResult.domain, cfg, notesPlugin);
    }
    
    // Ensure domains is always an array
    const domains = [routerResult.domain].filter(Boolean);

    const tasks = domains.map(async (dname) => {
      const dcfg = (cfg.domains || []).find(x => x.name === dname);
      if (!dcfg || dcfg.enabled === false) return null;

      // Try to pick instances (may return null if AI needs to decide)
      let instances = await pickInstancesForDomain(dcfg, cfg, userInput);
      console.log(`🔍 [ORCHESTRATE] Domain "${dname}" → instances: ${instances ? instances.join(', ') : 'null (AI will decide)'}`);
      
      // If instance router returns null, use all instances in domain (AI will decide)
      if (instances === null) {
        instances = dcfg.instances || [];
      }
      
      const reply = await runOneDomain({ userInput, domainName: dname, instances });
      return { domain: dname, reply };
    });

    const results = (await Promise.all(tasks)).filter(Boolean);

    console.log(`📊 [ORCHESTRATE] Results: ${results.length} domain(s) responded`);
    
    if (!results.length) return 'Nenašiel som vhodnú doménu na spracovanie požiadavky.';
    if (results.length === 1) {
      console.log(`✅ [ORCHESTRATE] Final reply (${results[0].reply?.length || 0} chars)`);
      return results[0].reply || '';
    }

    // ak odpovedá viac domén, prehľadne rozdeľ
    console.log(`✅ [ORCHESTRATE] Final reply (multi-domain, ${results.length} parts)`);
    return results
      .map(r => `### ${r.domain}\n\n${r.reply || '_bez odpovede_'}`)
      .join('\n\n');
  }
}

// ───────────────────────────────────────────────────────────────────────────────
// API
// ───────────────────────────────────────────────────────────────────────────────
app.post(['/api/command', '/assistant/api/command'], async (req, res) => {
  // Declare actor in outer scope so it's available in catch block
  let actor = 'unknown';
  
  try {
    const input = req.body?.input;
    if (!input || typeof input !== 'string') return res.status(400).json({ error: 'input.required' });
    
    // Log request info including user/role details
    actor = req.headers['x-user-id'] 
      || req.cookies?.user_id 
      || req.headers['x-device-id']
      || req.ip 
      || req.socket?.remoteAddress 
      || 'unknown';
    const startTime = Date.now();
    
    logger.info('Incoming request', {
      path: req.path,
      method: req.method,
      actor,
      ip: req.ip || req.socket?.remoteAddress || 'unknown',
      input_preview: redactUserInput(input).substring(0, 100)
    });
    
    const reply = await orchestrate(input, req);
    const durationMs = Date.now() - startTime;
    
    // Track successful request
    metrics.requests.inc({ action: 'command', adapter: 'orchestrate' });
    
    logger.info('Request completed', {
      path: req.path,
      method: req.method,
      actor,
      status: 200,
      duration_ms: durationMs,
      reply_length: reply?.length || 0
    });
    
    return res.json({ status: 'completed', reply });
  } catch (e) {
    // Track error
    metrics.errors.inc({ type: e.name || 'UnknownError' });
    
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
    let actor = resolveActor(req, cfg?.domains_router?.learning?.actor_resolution?.order);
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
    
    return res.json({
      user: actor,
      role: role,
      ip: clientIp,
      authMethod: authMethod,
      requiresLogin: authMethod === 'unknown'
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
    }
  } catch (err) {
    health.vector_db = { ok: false, error: String(err.message || err) };
  }
  
  // Overall health is OK only if all subsystems are OK
  health.ok = health.vector_db.ok;
  
  const status = health.ok ? 200 : 503;
  
  logger.info('Health check', {
    path: req.path,
    status,
    vector_db_ok: health.vector_db.ok
  });
  
  return res.status(status).json(health);
});

app.get('/metrics', (req, res) => {
  try {
    // Update adapter count gauge
    const adapterCount = Object.keys(global.REGISTRY || {}).length;
    metrics.adapters.set({ type: 'all' }, adapterCount);
    
    // Update rate limiter stats
    const rateLimiterStats = actorRateLimiter.getStats();
    for (const bucket of rateLimiterStats.buckets) {
      metrics.rateLimitTokens.set({ actor: bucket.actorId }, bucket.tokens);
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
const port = Number(process.env.PORT || 8088);
const server = app.listen(port, () => console.log(`Server beží na http://localhost:${port}  model=${model}`));
function shutdown(){ try { server.close(()=>process.exit(0)); } catch { process.exit(0); } }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

export default app;
