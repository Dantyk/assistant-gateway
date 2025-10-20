// src/plugins/openwrt-adapter.mjs
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import fs from 'node:fs';
import YAML from 'yaml';
import Database from 'better-sqlite3';
import { embeddingService } from '../core/embedding/embedding-service.mjs';

const pexec = promisify(execFile);

// HTTP helper
async function httpGet(url, timeoutMs = 10000) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  
  try {
    const response = await fetch(url, { 
      signal: controller.signal,
      headers: { 'Accept': 'application/json, text/plain, */*' }
    });
    clearTimeout(timeoutId);
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    
    const contentType = response.headers.get('content-type');
    if (contentType && contentType.includes('application/json')) {
      return await response.json();
    }
    return await response.text();
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      throw new Error(`HTTP request timeout after ${timeoutMs}ms`);
    }
    throw err;
  }
}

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
    '-o', 'BatchMode=yes',
    '-o', 'ConnectTimeout=5',
    `${user}@${host}`,
    cmd
  ];
  const { stdout, stderr } = await pexec('ssh', args, { timeout, maxBuffer: 2 * 1024 * 1024 });
  return { stdout: (stdout || '').trim(), stderr: (stderr || '').trim() };
}

export async function handle(ctx) {
  const { instancePath, instanceConfig, op, args } = ctx;
  
  // HTTP-based kidsweb operácie
  const httpCfg = instanceConfig?.connection?.http;
  if (httpCfg && op.startsWith('kids_')) {
    const baseUrl = httpCfg.base_url;
    const timeout = httpCfg.timeout_ms || 10000;
    
    if (op === 'kids_report') {
      const n = args?.n || 10;
      const url = `${baseUrl}/cgi-bin/kidsreport.sh?format=json&n=${n}`;
      try {
        const data = await httpGet(url, timeout);
        return { ok: true, data };
      } catch (err) {
        return { ok: false, error: `Failed to fetch ${url}: ${err.message}` };
      }
    }
    
    if (op === 'kids_report_ip') {
      const ip = args?.ip;
      if (!ip) return { ok: false, error: 'ip required' };
      const url = `${baseUrl}/cgi-bin/kidsreport.sh?format=json&selip=${ip}`;
      try {
        const data = await httpGet(url, timeout);
        return { ok: true, ip, data };
      } catch (err) {
        return { ok: false, error: `Failed to fetch ${url}: ${err.message}` };
      }
    }
    
    if (op === 'kids_set_limit') {
      const ip = args?.ip;
      const minutes = args?.minutes;
      if (!ip || !minutes) return { ok: false, error: 'ip and minutes required' };
      const url = `${baseUrl}/cgi-bin/kidsreport.sh?action=setlimit&ip=${ip}&limit=${minutes}`;
      try {
        const data = await httpGet(url, timeout);
        return { ok: true, ip, minutes, data };
      } catch (err) {
        return { ok: false, error: `Failed to fetch ${url}: ${err.message}` };
      }
    }
    
    if (op === 'kids_set_default_limit') {
      const minutes = args?.minutes;
      if (!minutes) return { ok: false, error: 'minutes required' };
      const url = `${baseUrl}/cgi-bin/kidsreport.sh?action=setlimit&ip=default&limit=${minutes}`;
      try {
        const data = await httpGet(url, timeout);
        return { ok: true, minutes, data };
      } catch (err) {
        return { ok: false, error: `Failed to fetch ${url}: ${err.message}` };
      }
    }
    
    if (op === 'kids_block') {
      const ip = args?.ip;
      if (!ip) return { ok: false, error: 'ip required' };
      const url = `${baseUrl}/cgi-bin/kidsreport.sh?action=block&ip=${ip}`;
      try {
        const data = await httpGet(url, timeout);
        return { ok: true, ip, action: 'blocked', data };
      } catch (err) {
        return { ok: false, error: `Failed to fetch ${url}: ${err.message}` };
      }
    }
    
    if (op === 'kids_unblock') {
      const ip = args?.ip;
      if (!ip) return { ok: false, error: 'ip required' };
      const url = `${baseUrl}/cgi-bin/kidsreport.sh?action=unblock&ip=${ip}`;
      try {
        const data = await httpGet(url, timeout);
        return { ok: true, ip, action: 'unblocked', data };
      } catch (err) {
        return { ok: false, error: `Failed to fetch ${url}: ${err.message}` };
      }
    }
  }
  
  // SSH-based generické OpenWrt operácie
  const ssh = getSSH(instanceConfig, instancePath);

  // ──────────────────────────────────────────────────────────────────
  // Generické OpenWrt operácie (ubus, uci, opkg)
  // ──────────────────────────────────────────────────────────────────
  
  // System info (ubus)
  if (op === 'system_info') {
    const result = await runSSH(ssh, 'ubus call system board');
    try {
      const data = JSON.parse(result.stdout);
      return { ok: true, data };
    } catch (err) {
      return { ok: false, error: 'Failed to parse system info', raw: result.stdout };
    }
  }
  
  // Network interface status (ubus)
  if (op === 'network_interface_status') {
    const iface = args?.interface || 'lan';
    const cmd = `ubus call network.interface.${iface} status`;
    const result = await runSSH(ssh, cmd);
    try {
      const data = JSON.parse(result.stdout);
      return { ok: true, interface: iface, data };
    } catch (err) {
      return { ok: false, error: `Failed to get status for ${iface}`, raw: result.stdout };
    }
  }
  
  // UCI config show
  if (op === 'uci_show') {
    const section = args?.section;
    if (!section) return { ok: false, error: 'section required (network, system, wireless, etc.)' };
    const cmd = `uci show ${section}`;
    const result = await runSSH(ssh, cmd);
    return { ok: true, section, stdout: result.stdout };
  }
  
  // UCI config get
  if (op === 'uci_get') {
    const path = args?.path;
    if (!path) return { ok: false, error: 'path required (e.g. network.lan.ipaddr)' };
    const cmd = `uci get ${path}`;
    const result = await runSSH(ssh, cmd);
    if (result.stderr) return { ok: false, error: result.stderr };
    return { ok: true, path, value: result.stdout };
  }
  
  // UCI config set (requires confirmation)
  if (op === 'uci_set') {
    const path = args?.path;
    const value = args?.value;
    const section = args?.section;
    const service = args?.service;
    if (!path || !value || !section || !service) {
      return { ok: false, error: 'path, value, section, and service required' };
    }
    const cmd = `uci set ${path}='${value}' && uci commit ${section} && /etc/init.d/${service} reload`;
    const result = await runSSH(ssh, cmd);
    if (result.stderr) return { ok: false, error: result.stderr };
    return { ok: true, path, value, stdout: result.stdout };
  }
  
  // OPKG list installed packages
  if (op === 'opkg_list') {
    const result = await runSSH(ssh, 'opkg list-installed');
    return { ok: true, stdout: result.stdout };
  }
  
  // OPKG update package lists
  if (op === 'opkg_update') {
    const result = await runSSH(ssh, 'opkg update');
    return { ok: true, stdout: result.stdout };
  }
  
  // OPKG install package (requires confirmation)
  if (op === 'opkg_install') {
    const pkg = args?.package;
    if (!pkg) return { ok: false, error: 'package name required' };
    const cmd = `opkg update && opkg install ${pkg}`;
    const result = await runSSH(ssh, cmd);
    if (result.stderr && result.stderr.includes('error')) {
      return { ok: false, error: result.stderr };
    }
    return { ok: true, package: pkg, stdout: result.stdout };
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
