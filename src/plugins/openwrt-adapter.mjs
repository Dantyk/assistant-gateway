// src/plugins/openwrt-adapter.mjs
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import fs from 'node:fs';

const pexec = promisify(execFile);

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

  return { ok: false, error: `unknown op: ${op}` };
}
