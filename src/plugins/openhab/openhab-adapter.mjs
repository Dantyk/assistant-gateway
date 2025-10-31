// src/plugins/openhab-adapter.mjs
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import Database from 'better-sqlite3';
import { embeddingService } from '../../core/embedding/embedding-service.mjs';
import { Errors } from '../../core/errors/app-error.mjs';

function abs(base, rel) { return path.resolve(base, rel); }
function lc(s) { return String(s || '').toLowerCase(); }

/**
 * Base capabilities provided by OpenHAB plugin
 * All openHAB adapters inherit these by default.
 * 
 * Note: Capability IDs are relaxed strings - adapters can define custom
 * capabilities beyond this base set. Use constants from types.mjs as helpers,
 * or define adapter-specific IDs as needed.
 */
export const BASE_CAPABILITIES = [
  {
    id: 'lights.get',
    description: 'Get light status',
    examples: ['svetlo', 'svetlá', 'žiarovka', 'lamp', 'light', 'osvetlenie'],
    operation: 'hab_get_item',
    params: { required: ['item'] }
  },
  {
    id: 'lights.set',
    description: 'Control lights (on/off/dim)',
    examples: ['zapni', 'vypni', 'stlm', 'rozsvieť', 'zhasni', 'turn on', 'turn off', 'dim'],
    operation: 'hab_send_command',
    params: { required: ['item', 'command'] }
  },
  {
    id: 'scenes.get',
    description: 'Get scene status',
    examples: ['scéna', 'scene', 'mód', 'mode'],
    operation: 'hab_get_item',
    params: { required: ['item'] }
  },
  {
    id: 'scenes.set',
    description: 'Activate scene',
    examples: ['aktivuj', 'spusti', 'activate', 'run scene'],
    operation: 'hab_send_command',
    params: { required: ['item', 'command'] }
  },
  {
    id: 'climate.get',
    description: 'Get temperature/climate status',
    examples: ['teplota', 'temperature', 'termostat', 'klimatizácia', 'teplo', 'chlad'],
    operation: 'hab_get_item',
    params: { required: ['item'] }
  },
  {
    id: 'climate.set',
    description: 'Set temperature/climate',
    examples: ['nastav teplotu', 'zmeň teplotu', 'set temperature', 'adjust thermostat'],
    operation: 'hab_send_command',
    params: { required: ['item', 'command'] }
  },
  {
    id: 'blinds.get',
    description: 'Get blinds/shutters position',
    examples: ['roleta', 'žalúzia', 'blinds', 'shutters', 'okná'],
    operation: 'hab_get_item',
    params: { required: ['item'] }
  },
  {
    id: 'blinds.set',
    description: 'Control blinds (up/down/position)',
    examples: ['zdvihni', 'spusť', 'otvor', 'zatvor', 'open', 'close', 'up', 'down'],
    operation: 'hab_send_command',
    params: { required: ['item', 'command'] }
  }
];

/**
 * Get effective capabilities for this adapter instance
 * Applies disables and extras from adapter config
 */
export function getCapabilities(adapterConfig) {
  let capabilities = [...BASE_CAPABILITIES];
  
  const capConfig = adapterConfig?.capabilities || {};
  
  // Apply disables
  if (capConfig.disables && Array.isArray(capConfig.disables)) {
    const disabled = new Set(capConfig.disables);
    capabilities = capabilities.filter(cap => !disabled.has(cap.id));
  }
  
  // Add extras
  if (capConfig.extras && Array.isArray(capConfig.extras)) {
    capabilities = capabilities.concat(capConfig.extras);
  }
  
  return capabilities;
}

function getConn(cfg) {
  const base = cfg?.connection?.base_url;
  const token = cfg?.connection?.token || null;
  if (!base) throw new Error('openhab: missing connection.base_url');
  return { base: base.replace(/\/+$/,''), token };
}

async function habGetItem({ base, token }, item) {
  const url = `${base}/rest/items/${encodeURIComponent(item)}`;
  const resp = await fetch(url, {
    headers: {
      'Accept': 'application/json',
      ...(token ? { 'Authorization': `Bearer ${token}` } : {})
    },
  });
  if (!resp.ok) throw new Error(`openhab get_item HTTP ${resp.status}`);
  const j = await resp.json();
  const state = j?.state ?? null;
  let num = null;
  if (state != null) {
    const n = Number(state);
    if (!Number.isNaN(n)) num = n;
  }
  return { item, state, number: num, raw: j };
}

async function habSetItem({ base, token }, item, value) {
  const url = `${base}/rest/items/${encodeURIComponent(item)}`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain',
      ...(token ? { 'Authorization': `Bearer ${token}` } : {})
    },
    body: String(value)
  });
  if (!resp.ok) throw new Error(`openhab set_item HTTP ${resp.status}`);
  return { item, value, ok: true };
}

function loadLexicon(instPath, instCfg) {
  const lf = instCfg?.lexicon?.file;
  if (!lf) return null;
  const p = abs(instPath, lf);
  if (!fs.existsSync(p)) return null;
  const txt = fs.readFileSync(p, 'utf8');
  const data = YAML.parse(txt) || {};
  const items = (data.items || []).map(it => ({
    item: String(it.item),
    names: (it.names || []).map(lc)
  }));
  return { items };
}

function simpleSemanticMap(lex, query, topK = 5) {
  if (!lex) return [];
  const q = lc(query);
  const scored = [];
  for (const it of (lex.items || [])) {
    let score = 0;
    for (const nm of it.names) {
      if (!nm) continue;
      if (q.includes(nm)) score = Math.max(score, Math.min(0.99, nm.length / Math.max(q.length, 1)));
    }
    if (score > 0) scored.push({ item: it.item, score });
  }
  scored.sort((a,b)=>b.score-a.score);
  return scored.slice(0, topK);
}

function normalize(vec) {
  let s = 0;
  for (const v of vec) s += v*v;
  const n = Math.sqrt(s) || 1;
  return vec.map(v => v/n);
}

async function embedQuery(text, semanticConfig) {
  return await embeddingService.generateQueryEmbedding(text, semanticConfig);
}

function cosine(a, b) {
  let s = 0;
  for (let i = 0; i < a.length && i < b.length; i++) s += a[i]*b[i];
  return s;
}

function searchIndex(instPath, instCfg, qvec, topK) {
  const idxPath = path.resolve(instPath, instCfg?.semantic?.index_path || './semantic.index.sqlite');
  if (!fs.existsSync(idxPath)) return null;
  const db = new Database(idxPath, {});
  try {
    const rows = db.prepare(`SELECT item, text, vec_json FROM embeds`).all();
    const scores = new Map(); // item -> max score
    for (const r of rows) {
      const v = JSON.parse(r.vec_json);
      const s = cosine(qvec, v);
      const prev = scores.get(r.item);
      if (prev == null || s > prev) scores.set(r.item, s);
    }
    return Array.from(scores.entries())
      .map(([item, score]) => ({ item, score }))
      .sort((a,b)=>b.score-a.score)
      .slice(0, topK);
  } finally {
    try { db.close(); } catch {}
  }
}

export async function handle(ctx) {
  const { instancePath, instanceConfig, op, args } = ctx;
  const conn = getConn(instanceConfig);

  if (op === 'hab_get_item') {
    const { item, as_number = true } = args || {};
    if (!item) throw Errors.MissingField('item');
    const out = await habGetItem(conn, item);
    if (as_number && typeof out.number === 'number') {
      return { ok: true, item: out.item, value: out.number, raw: out.raw };
    }
    return { ok: true, item: out.item, value: out.state, raw: out.raw };
  }

  if (op === 'hab_set_item') {
    const { item, value } = args || {};
    if (!item) throw Errors.MissingField('item');
    if (value == null) throw Errors.MissingField('value');
    const out = await habSetItem(conn, item, value);
    return { ok: true, ...out };
  }

  if (op === 'semantic_map') {
    const { query, top_k = 5 } = args || {};
    if (!query) throw Errors.MissingField('query');

    // Prefer embeddings index, fallback na lexikon
    if (instanceConfig?.semantic?.provider) {
      try {
        const qvec = await embedQuery(query, instanceConfig.semantic);
        const hits = searchIndex(instancePath, instanceConfig, qvec, top_k);
        if (hits && hits.length) return { ok: true, items: hits };
      } catch (e) {
        console.error('[openhab-adapter] Embedding query failed, falling back to lexicon:', e);
        // padni na lexikon
      }
    }

    const lex = loadLexicon(instancePath, instanceConfig);
    const items = simpleSemanticMap(lex, query, top_k);
    return { ok: true, items };
  }

  throw Errors.OperationNotAllowed(op, instanceConfig?.driver || 'openhab');
}

// ───────────────────────────────────────────────────────────────────────────────
// Adapter Contract (required interface)
// ───────────────────────────────────────────────────────────────────────────────

/**
 * Initialize adapter instance (optional setup)
 * @param {string} instanceId - Instance identifier
 * @param {Object} instanceConfig - Instance configuration
 */
export async function init(instanceId, instanceConfig) {
  // OpenHAB adapter is stateless, no initialization needed
}

/**
 * List all operations supported by this adapter
 * @returns {Array<{id: string, operation: string, params: Object}>}
 */
export function listOps() {
  return BASE_CAPABILITIES.map(cap => ({
    id: cap.id,
    operation: cap.operation,
    params: cap.params || {}
  }));
}

/**
 * Health check for adapter instance
 * @param {Object} instanceConfig - Instance configuration
 * @returns {Promise<{ok: boolean, message?: string}>}
 */
export async function health(instanceConfig) {
  try {
    const baseUrl = instanceConfig.base_url || 'http://localhost:8080';
    const response = await fetch(`${baseUrl}/rest/systeminfo`, {
      headers: instanceConfig.auth_header ? { Authorization: instanceConfig.auth_header } : {}
    });
    
    if (response.ok) {
      return { ok: true, message: 'OpenHAB adapter healthy (REST API OK)' };
    }
    
    throw Errors.ExternalAPIError('OpenHAB', response.status, `REST API returned ${response.status}`);
  } catch (err) {
    throw Errors.AdapterError(instanceConfig?.driver || 'openhab', 'health', 'Health check failed', {}, err);
  }
}
