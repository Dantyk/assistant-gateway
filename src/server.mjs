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
import { initDispatcher, dispatchToolCall } from './core/exec/dispatcher.mjs';
import { pickDomains, saveDomainChoice } from './core/router/domain-router.mjs';
import { pickInstancesForDomain } from './core/router/instance-router.mjs';
import { buildPromptForDomain } from './core/prompt/prompt-builder.mjs';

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
// ───────────────────────────────────────────────────────────────────────────────
async function runOneDomain({ userInput, domainName, instances }) {
  // Get domain config to register ALL available instances for this domain
  const dcfg = (cfg.domains || []).find(x => x.name === domainName);
  const domainInstances = dcfg?.instances || [];
  
  // ALWAYS include global_notes as a system-wide service available to all domains
  const instancesToRegister = new Set([...domainInstances, 'global_notes']);
  
  // Registruj všetky inštancie pre doménu + global_notes
  await initDispatcher(cfg, { onlyInstances: instancesToRegister });

  // System prompt: doménové + inštančné inštrukcie (pre vybrané inštancie)
  const system = buildPromptForDomain(cfg, domainName, instances);

  const messages = [
    { role: 'system', content: system },
    { role: 'user', content: userInput }
  ];
  const tools = buildCallToolDef();

  // FORCE tool calling pre Notes queries
  const needsToolCall = userInput.toLowerCase().includes('poznám') || 
                        userInput.toLowerCase().includes('note') ||
                        userInput.toLowerCase().includes('zoznam');
  
  // 1) prvé kolo – model si vyžiada tool-cally
  const r1 = await openai.chat.completions.create({
    model,
    messages,
    tools,
    tool_choice: needsToolCall ? 'required' : 'auto',
    temperature: serverCfg.temperature ?? 0.2
  });
  const m1 = r1.choices?.[0]?.message;
  if (!m1) return '';

  messages.push(m1);

  // 2) odošli výsledky nástrojov
  const calls = m1.tool_calls || [];
  
  if (calls.length) {
    console.log(`\n🔧 [TOOL CALLS] AI made ${calls.length} tool call(s):`);
    for (const tc of calls) {
      if (tc.type !== 'function' || tc.function?.name !== 'call_tool') continue;
      let args = {};
      try { args = JSON.parse(tc.function.arguments || '{}'); } catch {}
      // očakávame tvar: { plugin, instance, op, args }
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
    console.log('');

    // 3) finálne kolo – model s odpoveďou
    const r2 = await openai.chat.completions.create({
      model,
      messages,
      temperature: serverCfg.temperature ?? 0.2
    });
    return r2.choices?.[0]?.message?.content || '';
  }

  // Model nepoužil tools - pre Notes operácie to je chyba
  if (needsToolCall) {
    return 'Chyba: Model nepoužil potrebné nástroje pre zobrazenie poznámok. Skúste znova.';
  }

  // bez toolov – priamo odpovedal
  return m1.content || '';
}

// ───────────────────────────────────────────────────────────────────────────────
// Orchestrácia: výber domén (aj multi-target), výber inštancií, spustenie paralelne
// ───────────────────────────────────────────────────────────────────────────────
async function orchestrate(userInput, req) {
  console.log(`\n🎯 [ORCHESTRATE] User input: "${userInput}"`);
  const actor = resolveActor(req, cfg?.domains_router?.learning?.actor_resolution?.order);
  console.log(`👤 [ORCHESTRATE] Actor: ${actor}`);
  
  // Get global_notes plugin for domain caching
  await initDispatcher(cfg, { onlyInstances: ['global_notes'] });
  const notesPlugin = global.__DISPATCHER__?.['global_notes'];
  
  // Try to pick domain (may return null if AI needs to decide)
  let domains = await pickDomains(userInput, cfg, actor, notesPlugin);
  console.log(`📂 [ORCHESTRATE] Picked domain(s): ${domains ? domains.map(d => d.name).join(', ') : 'null (AI will decide)'}`);

  
  // If router returns null, let AI decide via system prompt
  if (domains === null) {
    // Build system prompt with domain selection instructions
    const systemPromptPath = './prompts/system_prompt.md';
    let systemPrompt = '';
    try {
      systemPrompt = await fs.promises.readFile(systemPromptPath, 'utf-8');
    } catch (error) {
      console.warn('[orchestrate] Failed to load system_prompt.md:', error.message);
    }
    
    // Get list of available domains
    const validDomains = (cfg.domains || []).filter(d => d.enabled).map(d => d.name);
    const domainList = validDomains.join(', ');
    
    // Ask AI to select domain
    const domainSelectionMsg = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `Vyber doménu pre túto otázku: "${userInput}"\n\nDostupné domény: ${domainList}\n\nOdpovedz IBA názvom domény bez vysvetlenia (napr. "my-smarthome" alebo "my-intranet").` }
    ];
    
    const aiDomainChoice = await openai.chat.completions.create({
      model,
      messages: domainSelectionMsg,
      temperature: 0.1,
      max_tokens: 30
    });
    
    let selectedDomain = aiDomainChoice.choices?.[0]?.message?.content?.trim().toLowerCase();
    
    // Parse AI response - extract domain name from various formats
    for (const domain of validDomains) {
      if (selectedDomain.includes(domain)) {
        selectedDomain = domain;
        break;
      }
    }
    
    // Validate AI selection
    if (selectedDomain && validDomains.includes(selectedDomain)) {
      domains = [selectedDomain];
      // Save AI's choice for future caching
      await saveDomainChoice(actor, selectedDomain, cfg, notesPlugin);
    } else {
      console.warn(`[orchestrate] Invalid domain selected, using fallback: ${validDomains[0]}`);
      domains = [validDomains[0]];
    }
  }
  
  // Ensure domains is always an array
  if (!Array.isArray(domains)) {
    domains = [domains].filter(Boolean);
  }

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

// ───────────────────────────────────────────────────────────────────────────────
// API
// ───────────────────────────────────────────────────────────────────────────────
app.post(['/api/command', '/assistant/api/command'], async (req, res) => {
  try {
    const input = req.body?.input;
    if (!input || typeof input !== 'string') return res.status(400).json({ error: 'input.required' });
    const reply = await orchestrate(input, req);
    return res.json({ status: 'completed', reply });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
});

app.get('/healthz', (_req, res) => res.json({ ok: true, ts: Date.now(), mode: 'chat-completions' }));
app.get('/', (_req, res) => res.redirect('/assistant/'));

// ───────────────────────────────────────────────────────────────────────────────
const port = Number(process.env.PORT || 8088);
const server = app.listen(port, () => console.log(`Server beží na http://localhost:${port}  model=${model}`));
function shutdown(){ try { server.close(()=>process.exit(0)); } catch { process.exit(0); } }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

export default app;
