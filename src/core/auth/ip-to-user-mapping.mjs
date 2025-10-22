/**
 * IP-to-User Mapping for SSO (Single Sign-On)
 * 
 * Maps IP addresses to user profiles for automatic authentication.
 * This prevents users from manually selecting arbitrary user IDs.
 * 
 * Usage:
 * - Add IP → user mappings to global_notes with key: ip_to_user_map
 * - Or define static mappings in config/assistant.yaml
 */

import ipaddr from 'ipaddr.js';

/**
 * Resolve user from IP address using IP-to-user mapping
 * 
 * @param {string} clientIp - Client IP address (e.g. "192.168.1.74")
 * @param {Object} authConfig - Auth configuration from assistant.yaml
 * @param {Object} notesPlugin - Notes plugin for dynamic mappings
 * @returns {Promise<string|null>} - User ID or null if not found
 */
export async function resolveUserFromIP(clientIp, authConfig, notesPlugin) {
  if (!clientIp) return null;
  
  // Normalize IPv6-mapped IPv4 (::ffff:192.168.1.74 → 192.168.1.74)
  let normalizedIp = clientIp;
  if (clientIp.startsWith('::ffff:')) {
    normalizedIp = clientIp.substring(7);
  }
  
  console.log(`[ip-sso] Resolving user for IP: ${normalizedIp}`);
  
  // 1. Check static mappings from config
  const staticMappings = authConfig?.ip_to_user_map || {};
  if (staticMappings[normalizedIp]) {
    const userId = staticMappings[normalizedIp];
    console.log(`[ip-sso] Static mapping found: ${normalizedIp} → ${userId}`);
    return userId;
  }
  
  // 2. Check CIDR ranges from config
  const cidrMappings = authConfig?.ip_cidr_to_user || [];
  for (const mapping of cidrMappings) {
    const { cidr, user } = mapping;
    if (isIpInCIDR(normalizedIp, cidr)) {
      console.log(`[ip-sso] CIDR mapping found: ${normalizedIp} in ${cidr} → ${user}`);
      return user;
    }
  }
  
  // 3. Check dynamic mappings from global_notes
  if (notesPlugin?.operations?.note_get) {
    try {
      const result = await notesPlugin.operations.note_get({ 
        key: 'ip_to_user_map' 
      });
      
      const dynamicMappings = result?.record?.value || result?.value || {};
      
      if (dynamicMappings[normalizedIp]) {
        const userId = dynamicMappings[normalizedIp];
        console.log(`[ip-sso] Dynamic mapping found: ${normalizedIp} → ${userId}`);
        return userId;
      }
    } catch (error) {
      console.warn(`[ip-sso] Failed to load dynamic mappings:`, error.message);
    }
  }
  
  // 4. No mapping found
  console.log(`[ip-sso] No mapping found for IP: ${normalizedIp}`);
  return null;
}

/**
 * Check if IP address is in CIDR range
 * @param {string} ip - IP address (e.g. "192.168.1.74")
 * @param {string} cidr - CIDR notation (e.g. "192.168.1.0/24")
 * @returns {boolean}
 */
function isIpInCIDR(ip, cidr) {
  try {
    const addr = ipaddr.parse(ip);
    const range = ipaddr.parseCIDR(cidr);
    return addr.match(range);
  } catch (error) {
    console.warn(`[ip-sso] Invalid IP/CIDR: ${ip} / ${cidr}`, error.message);
    return false;
  }
}

/**
 * Get device info from MAC address lookup
 * (Requires network scanning or DHCP lease access)
 * 
 * @param {string} clientIp - Client IP address
 * @returns {Promise<Object|null>} - Device info { mac, hostname, vendor }
 */
export async function getDeviceInfo(clientIp) {
  // TODO: Implement MAC lookup via:
  // - ARP table parsing (requires root)
  // - DHCP leases file (/var/lib/dhcp/dhcpd.leases)
  // - Router API (OpenWrt)
  
  return null;
}

export default {
  resolveUserFromIP,
  getDeviceInfo
};
