// src/plugins/openwrt-adapter.mjs
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import fs from 'node:fs';
import YAML from 'yaml';
import Database from 'better-sqlite3';
import { embeddingService } from '../core/embedding/embedding-service.mjs';

const pexec = promisify(execFile);

function loadLexicon(instPath, instCfg) {
  const lxFile = instCfg?.lexicon?.file;
  if (!lxFile) return [];
  const abs = path.resolve(instPath, lxFile);
  if (!fs.existsSync(abs)) return [];
  const txt = fs.readFileSync(abs, 'utf8');
  const data = YAML.parse(txt) || {};
  return data.items || [];
}

function simpleSemanticMap(lex, query, topK = 5) {
  const q = query.toLowerCase();
  const scored = [];
  for (const it of lex) {
    const item = String(it.item);
    const names = (it.names || []).map(s => String(s).toLowerCase());
    let score = 0;
    if (item.toLowerCase().includes(q)) score += 1;
    for (const n of names) {
      if (n.includes(q)) score += 0.8;
    }
    if (score > 0) scored.push({ item, score });
  }
  scored.sort((a,b) => b.score - a.score);
  return scored.slice(0, topK);
}

function cosine(a, b) {
  let s = 0;
  for (let i = 0; i < a.length && i < b.length; i++) s += a[i]*b[i];
  return s;
}

async function embedQuery(text, semanticConfig) {
  return await embeddingService.generateQueryEmbedding(text, semanticConfig);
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

function getSSH(cfg, instPath) {
  const ssh = cfg?.connection?.ssh || {};
  const host = ssh.host;
  const user = ssh.user || 'root';
  const keyPath = ssh.key_path ? path.resolve(instPath, ssh.key_path) : null;
  const timeout = ssh.timeout_ms ?? 20000;
  if (!host || !keyPath) throw new Error('openwrt: missing ssh.host or ssh.key_path');
  if (!fs.existsSync(keyPath)) throw new Error(`openwrt: ssh key not found: ${keyPath}`);
  return { host, user, keyPath, timeout };
}

async function runSSH({ host, user, keyPath, timeout }, cmd) {
  const args = [
    '-i', keyPath,
    '-o', 'StrictHostKeyChecking=no',
    '-o', 'UserKnownHostsFile=/dev/null',
    `${user}@${host}`,
    cmd
  ];
  const { stdout, stderr } = await pexec('ssh', args, { timeout, maxBuffer: 2 * 1024 * 1024 });
  return { stdout: (stdout || '').trim(), stderr: (stderr || '').trim() };
}

export async function handle(ctx) {
  const { instancePath, instanceConfig, op, args } = ctx;
  const ssh = getSSH(instanceConfig, instancePath);

  // kidsctl (sieť)
  if (op === 'net_list')      return { ok: true, ...(await runSSH(ssh, '/usr/local/bin/kidsctl.sh list')) };
  if (op === 'net_blocked')   return { ok: true, ...(await runSSH(ssh, '/usr/local/bin/kidsctl.sh blocked')) };
  if (op === 'net_block')     { const ip = args?.ip; if (!ip) return { ok:false, error:'ip required' };
                                return { ok: true, ip, ...(await runSSH(ssh, `/usr/local/bin/kidsctl.sh block ${ip}`)) }; }
  if (op === 'net_unblock')   { const ip = args?.ip; if (!ip) return { ok:false, error:'ip required' };
                                return { ok: true, ip, ...(await runSSH(ssh, `/usr/local/bin/kidsctl.sh unblock ${ip}`)) }; }

  // kidsweb (web štatistiky)
  if (op === 'web_status')    return { ok: true, ...(await runSSH(ssh, '/usr/local/bin/kidsweb.sh status')) };
  if (op === 'web_enable')    return { ok: true, ...(await runSSH(ssh, '/usr/local/bin/kidsweb.sh enable')) };
  if (op === 'web_disable')   return { ok: true, ...(await runSSH(ssh, '/usr/local/bin/kidsweb.sh disable')) };
  if (op === 'web_top')       { const days = Number.isInteger(args?.days) ? args.days : 1;
                                return { ok: true, days, ...(await runSSH(ssh, `/usr/local/bin/kidsweb.sh top ${days}`)) }; }

  // kidsquota (kvóty)
  if (op === 'quota_set_limit') {
    const t = String(args?.target || '').toLowerCase();
    const m = parseInt(args?.minutes, 10);
    if (!t || Number.isNaN(m)) return { ok:false, error:'target, minutes required' };
    return { ok:true, target:t, minutes:m, ...(await runSSH(ssh, `/usr/local/bin/kidsquota.sh set-limit ${t} ${m}`)) };
  }

  // semantic mapping
  if (op === 'semantic_map') {
    const { query, top_k = 5 } = args || {};
    if (!query) return { ok: false, error: 'query required' };

    // Prefer embeddings index, fallback na lexikon
    if (instanceConfig?.semantic?.provider) {
      try {
        const qvec = await embedQuery(query, instanceConfig.semantic);
        const hits = searchIndex(instancePath, instanceConfig, qvec, top_k);
        if (hits && hits.length) return { ok: true, items: hits };
      } catch (e) {
        console.error('[openwrt-adapter] Embedding query failed, falling back to lexicon:', e);
        // padni na lexikon
      }
    }

    const lex = loadLexicon(instancePath, instanceConfig);
    const items = simpleSemanticMap(lex, query, top_k);
    return { ok: true, items };
  }

  return { ok: false, error: `unknown op: ${op}` };
}
