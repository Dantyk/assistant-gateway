// src/instances/kidsweb/kidsweb-adapter.mjs
// Kidsweb OpenWrt router adapter - HTTP API pre rodičovskú kontrolu
// Rozširuje openwrt-adapter o špecifické kids_* operácie

import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import crypto from 'node:crypto';
import { handle as handleOpenWrt, getSSH, runSSH } from '../../plugins/openwrt/openwrt-adapter.mjs';
import { Errors } from '../../core/errors/app-error.mjs';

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

/**
 * Helper pre IPv4 validáciu v povolenom rozsahu
 */
function ipAllowed(ip) {
  // Povoliť iba 192.168.40.x rozsah (kids subnet)
  return /^192\.168\.40\.\d{1,3}$/.test(ip);
}

/**
 * Initialize kidsweb adapter (required by adapter contract)
 */
export async function init(instanceId, instanceConfig) {
  console.log(`[kidsweb-adapter] Initialized instance: ${instanceId}`);
  return { ok: true };
}

/**
 * List available operations (required by adapter contract)
 */
export function listOps() {
  return [
    { id: 'kids_report', operation: 'kids_report', params: ['n'] },
    { id: 'kids_report_ip', operation: 'kids_report_ip', params: ['ip'] },
    { id: 'kids_set_limit', operation: 'kids_set_limit', params: ['ip', 'minutes'] },
    { id: 'kids_set_default_limit', operation: 'kids_set_default_limit', params: ['minutes'] },
    { id: 'kids_block', operation: 'kids_block', params: ['ip'] },
    { id: 'kids_unblock', operation: 'kids_unblock', params: ['ip'] },
    // Plus all OpenWrt operations (delegated)
    { id: 'net_list', operation: 'net_list', params: [] },
    { id: 'net_get_wifi', operation: 'net_get_wifi', params: [] },
    { id: 'net_set_wifi', operation: 'net_set_wifi', params: ['ssid', 'password'] },
    { id: 'net_get_dhcp', operation: 'net_get_dhcp', params: [] },
    { id: 'net_get_firewall', operation: 'net_get_firewall', params: [] },
    { id: 'net_list_devices', operation: 'net_list_devices', params: [] },
    { id: 'net_block_device', operation: 'net_block_device', params: ['mac'] },
    { id: 'net_get_quota', operation: 'net_get_quota', params: [] },
  ];
}

/**
 * Health check (required by adapter contract)
 */
export async function health(instanceConfig) {
  try {
    // Check HTTP endpoint
    const httpCfg = instanceConfig?.connection?.http;
    if (httpCfg) {
      const url = `${httpCfg.base_url}/cgi-bin/kidsreport.sh?format=json&n=1`;
      await httpGet(url, 5000);
    }
    
    // Check SSH connectivity (if configured)
    const sshCfg = instanceConfig?.connection?.ssh;
    if (sshCfg) {
      const ssh = getSSH(sshCfg);
      await runSSH(ssh, 'uname', 5000);
    }
    
    return { ok: true, message: 'Kidsweb adapter healthy (HTTP + SSH)' };
  } catch (err) {
    throw Errors.AdapterError('kidsweb', 'health', 'Health check failed', {}, err);
  }
}

/**
 * Handler pre kidsweb inštanciu
 * Obhospodaruje kids_* HTTP operácie + SSH kids scripty a deleguje ostatné na openwrt-adapter
 */
export async function handle(ctx) {
  const { instancePath, instanceConfig, op, args } = ctx;
  
  // HTTP operácie pre kids management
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
        throw Errors.AdapterError('kidsweb', op, `Failed to fetch ${url}`, { url, n }, err);
      }
    }
    
    if (op === 'kids_report_ip') {
      const ip = args?.ip;
      if (!ip) throw Errors.MissingField('ip');
      const url = `${baseUrl}/cgi-bin/kidsreport.sh?format=json&selip=${ip}`;
      try {
        const data = await httpGet(url, timeout);
        return { ok: true, ip, data };
      } catch (err) {
        throw Errors.AdapterError('kidsweb', op, `Failed to fetch ${url}`, { url }, err);
      }
    }
    
    if (op === 'kids_set_limit') {
      const ip = args?.ip;
      const minutes = args?.minutes;
      if (!ip) throw Errors.MissingField('ip');
      if (!minutes) throw Errors.MissingField('minutes');
      const url = `${baseUrl}/cgi-bin/kidsreport.sh?action=setlimit&ip=${ip}&limit=${minutes}`;
      try {
        const data = await httpGet(url, timeout);
        return { ok: true, ip, minutes, data };
      } catch (err) {
        throw Errors.AdapterError('kidsweb', op, `Failed to fetch ${url}`, { url, ip, minutes }, err);
      }
    }
    
    if (op === 'kids_set_default_limit') {
      const minutes = args?.minutes;
      if (!minutes) throw Errors.MissingField('minutes');
      const url = `${baseUrl}/cgi-bin/kidsreport.sh?action=setlimit&ip=default&limit=${minutes}`;
      try {
        const data = await httpGet(url, timeout);
        return { ok: true, minutes, data };
      } catch (err) {
        throw Errors.AdapterError('kidsweb', op, `Failed to fetch ${url}`, { url, minutes }, err);
      }
    }
    
    if (op === 'kids_block') {
      const ip = args?.ip;
      if (!ip) throw Errors.MissingField('ip');
      const url = `${baseUrl}/cgi-bin/kidsreport.sh?action=block&ip=${ip}`;
      try {
        const data = await httpGet(url, timeout);
        return { ok: true, ip, action: 'blocked', data };
      } catch (err) {
        throw Errors.AdapterError('kidsweb', op, `Failed to fetch ${url}`, { url, ip }, err);
      }
    }
    
    if (op === 'kids_unblock') {
      const ip = args?.ip;
      if (!ip) throw Errors.MissingField('ip');
      const url = `${baseUrl}/cgi-bin/kidsreport.sh?action=unblock&ip=${ip}`;
      try {
        const data = await httpGet(url, timeout);
        return { ok: true, ip, action: 'unblocked', data };
      } catch (err) {
        throw Errors.AdapterError('kidsweb', op, `Failed to fetch ${url}`, { url, ip }, err);
      }
    }
  }
  
  // ──────────────────────────────────────────────────────────────────
  // SSH operácie pre kids management (quota, web, net)
  // ──────────────────────────────────────────────────────────────────
  
  const sshOps = [
    'quota_status', 'quota_report', 'quota_reset', 'quota_tick', 'quota_set_limit',
    'quota_get_limit', 'quota_whitelist',
    'web_enable', 'web_disable', 'web_status', 'web_top', 'web_top_ip', 'web_debug_ip', 'web_compact',
    'net_list', 'net_list_devices', 'net_blocked', 'net_block', 'net_unblock', 'net_activity', 'net_watch'
  ];
  
  if (sshOps.includes(op)) {
    const ssh = getSSH(instanceConfig, instancePath);
    
    // QUOTA operácie
    if (op === 'quota_status') {
      const { stdout, stderr } = await runSSH(ssh, '/usr/local/bin/kidsquota.sh status');
      return { ok: true, stdout, stderr };
    }
    
    if (op === 'quota_report') {
      const { stdout, stderr } = await runSSH(ssh, '/usr/local/bin/kidsquota.sh report');
      return { ok: true, stdout, stderr };
    }
    
    if (op === 'quota_reset') {
      const { stdout, stderr } = await runSSH(ssh, '/usr/local/bin/kidsquota.sh reset');
      return { ok: true, stdout, stderr };
    }
    
    if (op === 'quota_tick') {
      const sec = Number.isInteger(args?.sec) ? args.sec : 10;
      const kbps = Number.isInteger(args?.kbps) ? args.kbps : 8;
      const { stdout, stderr } = await runSSH(ssh, `/usr/local/bin/kidsquota.sh tick ${sec} ${kbps}`);
      return { ok: true, sec, kbps, stdout, stderr };
    }
    
    if (op === 'quota_set_limit') {
      const { target, minutes } = args || {};
      if (!target) throw Errors.MissingField('target');
      if (minutes == null) throw Errors.MissingField('minutes');
      const t = String(target).toLowerCase();
      if (t !== 'default' && !/^\d{1,3}(\.\d{1,3}){3}$/.test(t)) {
        throw Errors.InvalidField('target', t, 'IPv4 or "default"');
      }
      const min = parseInt(minutes, 10);
      if (!Number.isInteger(min) || min < 0) {
        throw Errors.InvalidField('minutes', minutes, '>= 0');
      }
      const { stdout, stderr } = await runSSH(ssh, `/usr/local/bin/kidsquota.sh set-limit ${t} ${min}`);
      return { ok: true, target: t, minutes: min, stdout, stderr };
    }
    
    if (op === 'quota_get_limit') {
      const { target } = args || {};
      if (!target) throw Errors.MissingField('target');
      const t = String(target).toLowerCase();
      if (t !== 'default' && !/^\d{1,3}(\.\d{1,3}){3}$/.test(t)) {
        throw Errors.InvalidField('target', t, 'IPv4 or "default"');
      }
      const { stdout, stderr } = await runSSH(ssh, `/usr/local/bin/kidsquota.sh get-limit ${t}`);
      return { ok: true, target: t, stdout, stderr };
    }
    
    if (op === 'quota_whitelist') {
      const { action, ip } = args || {};
      if (!['add', 'del', 'list', 'clear'].includes(action)) {
        throw Errors.InvalidField('action', action, 'add, del, list, or clear');
      }
      if ((action === 'add' || action === 'del') && (!ip || !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip))) {
        throw Errors.InvalidField('ip', ip, 'valid IPv4 for add/del');
      }
      const cmd = action === 'list' || action === 'clear'
        ? `/usr/local/bin/kidsquota.sh whitelist ${action}`
        : `/usr/local/bin/kidsquota.sh whitelist ${action} ${ip}`;
      const { stdout, stderr } = await runSSH(ssh, cmd);
      return { ok: true, action, ip: ip || null, stdout, stderr };
    }
    
    // WEB operácie
    if (op === 'web_enable') {
      const { stdout, stderr } = await runSSH(ssh, '/usr/local/bin/kidsweb.sh enable');
      return { ok: true, stdout, stderr };
    }
    
    if (op === 'web_disable') {
      const { stdout, stderr } = await runSSH(ssh, '/usr/local/bin/kidsweb.sh disable');
      return { ok: true, stdout, stderr };
    }
    
    if (op === 'web_status') {
      const { stdout, stderr } = await runSSH(ssh, '/usr/local/bin/kidsweb.sh status');
      return { ok: true, stdout, stderr };
    }
    
    if (op === 'web_top') {
      const days = Number.isInteger(args?.days) ? args.days : 1;
      const { stdout, stderr } = await runSSH(ssh, `/usr/local/bin/kidsweb.sh top ${days}`);
      return { ok: true, days, stdout, stderr };
    }
    
    if (op === 'web_top_ip') {
      const { ip } = args || {};
      const days = Number.isInteger(args?.days) ? args.days : 1;
      if (!ip || !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
        throw Errors.InvalidField('ip', ip, 'valid IPv4');
      }
      const { stdout, stderr } = await runSSH(ssh, `/usr/local/bin/kidsweb.sh top-ip ${ip} ${days}`);
      return { ok: true, ip, days, stdout, stderr };
    }
    
    if (op === 'web_debug_ip') {
      const { ip } = args || {};
      const min = Number.isInteger(args?.min) ? args.min : 10;
      if (!ip || !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
        throw Errors.InvalidField('ip', ip, 'valid IPv4');
      }
      const { stdout, stderr } = await runSSH(ssh, `/usr/local/bin/kidsweb.sh debug-ip ${ip} ${min}`);
      return { ok: true, ip, min, stdout, stderr };
    }
    
    if (op === 'web_compact') {
      const days = Number.isInteger(args?.days) ? args.days : 30;
      const { stdout, stderr } = await runSSH(ssh, `/usr/local/bin/kidsweb.sh compact ${days}`);
      return { ok: true, days, stdout, stderr };
    }
    
    // NET operácie
    // List devices (supports both net_list and net_list_devices operations)
    if (op === 'net_list' || op === 'net_list_devices') {
      const { stdout, stderr } = await runSSH(ssh, '/usr/local/bin/kidsctl.sh list');
      return { ok: true, stdout, stderr };
    }
    
    if (op === 'net_blocked') {
      const { stdout, stderr } = await runSSH(ssh, '/usr/local/bin/kidsctl.sh blocked');
      return { ok: true, stdout, stderr };
    }
    
    if (op === 'net_block') {
      const { ip } = args || {};
      if (!ip || !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
        throw Errors.InvalidField('ip', ip, 'valid IPv4');
      }
      if (!ipAllowed(ip)) {
        throw Errors.InvalidField('ip', ip, 'IP must be in allowed range (192.168.40.x)');
      }
      const { stdout, stderr } = await runSSH(ssh, `/usr/local/bin/kidsctl.sh block ${ip}`);
      return { ok: true, ip, stdout, stderr };
    }
    
    if (op === 'net_unblock') {
      const { ip } = args || {};
      if (!ip || !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
        throw Errors.InvalidField('ip', ip, 'valid IPv4');
      }
      if (!ipAllowed(ip)) {
        throw Errors.InvalidField('ip', ip, 'IP must be in allowed range (192.168.40.x)');
      }
      const { stdout, stderr } = await runSSH(ssh, `/usr/local/bin/kidsctl.sh unblock ${ip}`);
      return { ok: true, ip, stdout, stderr };
    }
    
    if (op === 'net_activity') {
      const sec = Number.isInteger(args?.sec) ? args.sec : 10;
      const kbps = Number.isInteger(args?.kbps) ? args.kbps : 8;
      const grace = Number.isInteger(args?.grace) ? args.grace : 20;
      const { stdout, stderr } = await runSSH(ssh, `/usr/local/bin/kidsctl.sh activity ${sec} ${kbps} ${grace}`);
      return { ok: true, sec, kbps, grace, stdout, stderr };
    }
    
    if (op === 'net_watch') {
      const sec = Number.isInteger(args?.sec) ? args.sec : 10;
      const kbps = Number.isInteger(args?.kbps) ? args.kbps : 8;
      const grace = Number.isInteger(args?.grace) ? args.grace : 20;
      const { stdout, stderr } = await runSSH(ssh, `/usr/local/bin/kidsctl.sh watch ${sec} ${kbps} ${grace}`);
      return { ok: true, sec, kbps, grace, stdout, stderr };
    }
  }
  
  // Deleguj všetky ostatné operácie (SSH, uci, atď.) na openwrt-adapter
  return handleOpenWrt(ctx);
}
