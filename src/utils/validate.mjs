export const isInt = (v) => Number.isInteger(v);
export const isIPv4 = (ip) => /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) && ip.split('.').every(o => +o>=0 && +o<=255);

function ipv4ToInt(ip){
  return ip.split('.').reduce((a,o)=> (a<<8) + (+o), 0) >>> 0;
}
export function ipInCIDR(ip, cidr){
  const m = cidr.split('/');
  if (m.length !== 2) return false;
  const base = ipv4ToInt(m[0]);
  const len  = parseInt(m[1],10);
  if (!(len>=0 && len<=32)) return false;
  const mask = len===0 ? 0 : (~0 << (32-len)) >>> 0;
  return (ipv4ToInt(ip) & mask) === (base & mask);
}

/** allowlist: array of prefixes alebo CIDR ("192.168.40." alebo "192.168.40.0/24") */
export function ipAllowed(ip, allowlist=[]) {
  if (!allowlist || allowlist.length===0) return true;
  return allowlist.some(rule => rule.includes('/') ? ipInCIDR(ip, rule) : ip.startsWith(rule));
}
