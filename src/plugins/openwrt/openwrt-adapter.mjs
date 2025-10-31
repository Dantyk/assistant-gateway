// src/plugins/openwrt-adapter.mjs
// Generický OpenWrt adapter pre SSH operácie (uci, ubus, opkg)
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import fs from 'node:fs';
import YAML from 'yaml';
import Database from 'better-sqlite3';
import { embeddingService } from '../../core/embedding/embedding-service.mjs';
import { logger } from '../../core/telemetry/logger.mjs';
import { Errors } from '../../core/errors/app-error.mjs';

/**
 * Security: Validate identifier contains only safe characters
 * Allowed: alphanumeric, dot, dash, underscore
 * Prevents command injection in UCI paths, service names, package names
 */
function SAFE(s) {
  if (typeof s !== 'string' || !/^[a-zA-Z0-9._-]+$/.test(s)) {
    throw new Error(`Invalid identifier: "${s}" - only alphanumeric, dot, dash, underscore allowed`);
  }
  return s;
}

/**
 * Security: Escape shell value for single-quoted strings
 * Converts: it's → 'it'\''s'
 * Use for wrapping values in sh() calls
 */
function sh(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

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

/**
 * Execute SSH command with security hardening
 * @param {object} config - SSH configuration
 * @param {string} config.host - Remote host
 * @param {string} config.user - SSH user
 * @param {string} config.keyPath - Path to SSH private key
 * @param {number} config.timeout - Command timeout in ms
 * @param {string} [config.known_hosts_file] - Path to known_hosts (optional)
 * @param {boolean} [config.insecure_hostkey] - Allow insecure host key checking (default: false)
 * @param {string} cmd - Command to execute
 */
export async function runSSH({ host, user, keyPath, timeout, known_hosts_file, insecure_hostkey }, cmd) {
  const args = ['-i', keyPath, '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5'];
  
  // Security: Strict host key checking by default (prevent MITM)
  if (insecure_hostkey === true) {
    logger.warn('SSH: Using insecure host key checking', { host });
    args.push('-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=/dev/null');
  } else {
    args.push('-o', 'StrictHostKeyChecking=yes');
    if (known_hosts_file) {
      args.push('-o', `UserKnownHostsFile=${known_hosts_file}`);
    }
  }
  
  args.push(`${user}@${host}`, cmd);
  
  try {
    const { stdout, stderr } = await pexec('ssh', args, { timeout, maxBuffer: 2 * 1024 * 1024 });
    return { stdout: (stdout || '').trim(), stderr: (stderr || '').trim() };
  } catch (err) {
    logger.error('SSH command failed', { host, cmd, error: err.message });
    throw err;
  }
}

export function getSSH(instanceConfig, instancePath) {
  const sshCfg = instanceConfig?.connection?.ssh;
  if (!sshCfg) throw new Error('Missing SSH config');
  const host = sshCfg.host;
  const user = sshCfg.user || 'root';
  const keyPath = path.resolve(instancePath, sshCfg.key_path || './ssh_key');
  const timeout = sshCfg.timeout_ms || 30000;
  const known_hosts_file = sshCfg.known_hosts_file ? path.resolve(instancePath, sshCfg.known_hosts_file) : undefined;
  const insecure_hostkey = sshCfg.insecure_hostkey === true;
  
  if (!fs.existsSync(keyPath)) {
    throw new Error(`SSH key not found: ${keyPath}`);
  }
  
  // Security: Enforce host-key pinning in production
  if (!insecure_hostkey && !known_hosts_file) {
    throw new Error(
      `SSH security violation: known_hosts_file is required when insecure_hostkey=false. ` +
      `Add 'known_hosts_file: "./known_hosts"' to connection.ssh in ${instanceConfig.driver || 'instance'} config.`
    );
  }
  
  if (known_hosts_file && !fs.existsSync(known_hosts_file)) {
    throw new Error(
      `SSH security violation: known_hosts file not found: ${known_hosts_file}. ` +
      `Run: ssh-keyscan ${host} > ${known_hosts_file}`
    );
  }
  
  return { host, user, keyPath, timeout, known_hosts_file, insecure_hostkey };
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
      throw Errors.AdapterError(instanceConfig?.driver || 'openwrt', op, 'Failed to parse system info', { stdout: result.stdout }, err);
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
      throw Errors.AdapterError(instanceConfig?.driver || 'openwrt', op, `Failed to get status for ${iface}`, { stdout: result.stdout, interface: iface }, err);
    }
  }
  
  // UCI config show
  if (op === 'uci_show') {
    const section = args?.section;
    if (!section) throw Errors.MissingField('section', { hint: 'network, system, wireless, etc.' });
    const cmd = `uci show ${section}`;
    const result = await runSSH(ssh, cmd);
    return { ok: true, section, stdout: result.stdout };
  }
  
  // UCI config get
  if (op === 'uci_get') {
    const path = args?.path;
    if (!path) throw Errors.MissingField('path', { hint: 'e.g. network.lan.ipaddr' });
    const cmd = `uci get ${path}`;
    const result = await runSSH(ssh, cmd);
    if (result.stderr) throw Errors.AdapterError(instanceConfig?.driver || 'openwrt', op, result.stderr, { path });
    return { ok: true, path, value: result.stdout };
  }
  
  // UCI set (write config value)
  if (op === 'uci_set') {
    const pathRaw = args?.path;
    const value = args?.value;
    const sectionRaw = args?.section;
    const serviceRaw = args?.service;
    if (!pathRaw || !value || !sectionRaw || !serviceRaw) {
      throw Errors.MissingField('path/value/section/service', { 
        required: ['path', 'value', 'section', 'service'],
        provided: { path: !!pathRaw, value: !!value, section: !!sectionRaw, service: !!serviceRaw }
      });
    }
    
    // Security: Validate identifiers contain only safe characters
    const path = SAFE(pathRaw);
    const section = SAFE(sectionRaw);
    const service = SAFE(serviceRaw);
    
    // Security: Base64 encode value to avoid any shell injection via quotes
    const b64 = Buffer.from(String(value), 'utf8').toString('base64');
    const cmd = [
      `VAL=$(printf %s ${sh(b64)} | base64 -d)`,
      `uci set ${path}="$VAL"`,
      `uci commit ${section}`,
      `/etc/init.d/${service} reload`
    ].join(' && ');
    
    const result = await runSSH(ssh, cmd);
    if (result.stderr) {
      logger.error('UCI set failed', { path, section, service, stderr: result.stderr });
      throw Errors.AdapterError(instanceConfig?.driver || 'openwrt', op, result.stderr, { path, section, service });
    }
    logger.info('UCI set successful', { path, section, service });
    return { ok: true, path, value: String(value).substring(0, 20) + '...', stdout: result.stdout };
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
    const pkgRaw = args?.package;
    if (!pkgRaw) throw Errors.MissingField('package');
    
    // Security: Validate package name contains only safe characters
    const pkg = SAFE(pkgRaw);
    
    const cmd = `opkg update && opkg install ${pkg}`;
    const result = await runSSH(ssh, cmd);
    if (result.stderr && result.stderr.includes('error')) {
      throw Errors.AdapterError(instanceConfig?.driver || 'openwrt', op, result.stderr, { package: pkg });
    }
    return { ok: true, package: pkg, stdout: result.stdout };
  }

  // semantic mapping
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
        console.error('[openwrt-adapter] Embedding query failed, falling back to lexicon:', e);
        // padni na lexikon
      }
    }

    const lex = loadLexicon(instancePath, instanceConfig);
    const items = simpleSemanticMap(lex, query, top_k);
    return { ok: true, items };
  }

  throw Errors.OperationNotAllowed(op, instanceConfig?.driver || 'openwrt');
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
  // OpenWrt adapter is stateless, no initialization needed
  logger.debug(`OpenWrt adapter initialized for instance: ${instanceId}`);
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
    // Check SSH connectivity
    const ssh = instanceConfig.ssh;
    if (!ssh || !ssh.host) {
      return { ok: false, message: 'SSH configuration missing' };
    }
    
    // Try a simple command (timeout 5s)
    const execAsync = promisify(execFile);
    const cmd = ['ssh', 
      '-o', 'ConnectTimeout=5',
      '-o', 'StrictHostKeyChecking=no',
      '-i', ssh.key_file,
      `${ssh.user}@${ssh.host}`,
      'echo healthy'
    ];
    
    const { stdout } = await execAsync(cmd[0], cmd.slice(1), { timeout: 5000 });
    if (stdout.trim() === 'healthy') {
      return { ok: true, message: 'OpenWrt adapter healthy (SSH OK)' };
    }
    
    throw Errors.AdapterError(instanceConfig?.driver || 'openwrt', 'health', 'SSH command failed');
  } catch (err) {
    throw Errors.AdapterError(instanceConfig?.driver || 'openwrt', 'health', 'Health check failed', {}, err);
  }
}
