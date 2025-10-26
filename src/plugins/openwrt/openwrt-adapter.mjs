// src/plugins/openwrt-adapter.mjs
// Generický OpenWrt adapter pre SSH operácie (uci, ubus, opkg)
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import fs from 'node:fs';
import YAML from 'yaml';
import Database from 'better-sqlite3';
import { embeddingService } from '../../core/embedding/embedding-service.mjs';

const pexec = promisify(execFile);

/**
 * Base capabilities provided by OpenWrt plugin
 * All OpenWrt adapters inherit these by default.
 * 
 * Note: Capability IDs are relaxed strings - adapters can define custom
 * capabilities beyond this base set. Use constants from types.mjs as helpers,
 * or define adapter-specific IDs as needed.
 */
export const BASE_CAPABILITIES = [
  {
    id: 'wifi.get',
    description: 'Get WiFi configuration (SSID, password)',
    examples: ['wifi', 'ssid', 'heslo', 'password', 'bezdrôtová sieť'],
    operation: 'net_get_wifi',
    params: { required: [] }
  },
  {
    id: 'wifi.set',
    description: 'Configure WiFi settings',
    examples: ['zmeň heslo', 'nastav wifi', 'change password', 'set ssid'],
    operation: 'net_set_wifi',
    params: { required: ['ssid', 'password'] }
  },
  {
    id: 'dhcp.get',
    description: 'Get DHCP configuration and leases',
    examples: ['dhcp', 'ip adresy', 'leases', 'pridelené ip'],
    operation: 'net_get_dhcp',
    params: { required: [] }
  },
  {
    id: 'firewall.get',
    description: 'Get firewall rules',
    examples: ['firewall', 'pravidlá', 'rules', 'port forward'],
    operation: 'net_get_firewall',
    params: { required: [] }
  },
  {
    id: 'devices.list',
    description: 'List connected devices',
    examples: ['zariadenia', 'devices', 'klienti', 'clients', 'pripojené', 'connected'],
    operation: 'net_list_devices',
    params: { required: [] }
  },
  {
    id: 'device.block',
    description: 'Block or unblock device/domain',
    examples: ['zablokuj', 'odblokuj', 'block', 'unblock', 'zakáž prístup'],
    operation: 'net_block_device',
    params: { required: ['target', 'action'] }
  },
  {
    id: 'quota.get',
    description: 'Get bandwidth quota/usage',
    examples: ['kvóta', 'quota', 'spotreba', 'usage', 'bandwidth'],
    operation: 'net_get_quota',
    params: { required: [] }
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

export async function runSSH({ host, user, keyPath, timeout }, cmd) {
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

export function getSSH(instanceConfig, instancePath) {
  const sshCfg = instanceConfig?.connection?.ssh;
  if (!sshCfg) throw new Error('Missing SSH config');
  const host = sshCfg.host;
  const user = sshCfg.user || 'root';
  const keyPath = path.resolve(instancePath, sshCfg.key_path || './ssh_key');
  const timeout = sshCfg.timeout_ms || 30000;
  if (!fs.existsSync(keyPath)) {
    throw new Error(`SSH key not found: ${keyPath}`);
  }
  return { host, user, keyPath, timeout };
}

export async function handle(ctx) {
  const { instancePath, instanceConfig, op, args } = ctx;
  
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
