import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
const execFileAsync = promisify(execFile);

/**
 * connection:
 *  host: "root@192.168.40.1"
 *  key_path: "/run/secrets/OPENWRT_KEY"
 *  options: ["-o","BatchMode=yes","-o","StrictHostKeyChecking=accept-new"]
 */
export async function sshRun(cmd, connection, { timeoutMs=20000, maxBuffer=2*1024*1024 } = {}) {
  const { host, key_path, options=[] } = connection || {};
  if (!host || !key_path) throw new Error("SSH connection missing host/key_path");
  if (!fs.existsSync(key_path)) throw new Error(`SSH key not found: ${key_path}`);

  const args = ['-i', key_path, ...options, host, cmd];
  const { stdout, stderr } = await execFileAsync('ssh', args, { timeout: timeoutMs, maxBuffer });
  return { stdout: (stdout||'').trim(), stderr: (stderr||'').trim() };
}
