// src/router/rbac.mjs
// Capability-based RBAC (Access Control List)

/**
 * Zistí rolu používateľa z kontextu
 * @param {Object} ctx - Context objekt (napr. { role: 'parent' })
 * @returns {string} ID roly (napr. 'parent', 'kid', 'admin', 'guest')
 */
export function resolveRole(ctx) {
  // ctx.role môže byť už nastavená v middleware/vyššej vrstve
  return ctx?.role || 'guest';
}

/**
 * Filtruje domény podľa RBAC politík (pre-filter)
 * @param {Array} domains - Zoznam všetkých domén z config.domains
 * @param {Object} authConfig - config.auth objekt s policies
 * @param {string} userRole - Rola používateľa (admin, parent, kid, guest)
 * @returns {Array} Filtrované domény, ktoré môže daná rola pristupovať
 */
export function filterEligibleDomains(domains, authConfig, userRole) {
  if (!authConfig?.policies?.domains) {
    // Žiadne RBAC politiky -> vrať všetky domény
    return domains;
  }
  
  const domainPolicies = authConfig.policies.domains;
  
  return domains.filter(domain => {
    const domainName = domain.name;
    const policy = domainPolicies[domainName];
    
    if (!policy) {
      // Žiadna politika pre túto doménu -> povoliť všetkým rolám
      return true;
    }
    
    // Kontrola allowed_roles (whitelist)
    if (policy.allowed_roles && Array.isArray(policy.allowed_roles)) {
      return policy.allowed_roles.includes(userRole);
    }
    
    // Kontrola denied_roles (blacklist)
    if (policy.denied_roles && Array.isArray(policy.denied_roles)) {
      return !policy.denied_roles.includes(userRole);
    }
    
    // Žiadne pravidlá -> povoliť
    return true;
  });
}

/**
 * Capability-based ACL check
 * Checks if user/role is allowed to execute a specific capability
 * 
 * @param {Object} params
 * @param {string} [params.user] - User ID (actor)
 * @param {string} [params.role] - User role (admin, parent, kid, guest)
 * @param {string} params.capabilityId - Capability ID (e.g., "lights.set", "wifi.get")
 * @param {Object} params.cfg - Config object with acl.roles definition
 * @returns {boolean} True if allowed, false if denied
 */
export function isCapabilityAllowed({ user, role, capabilityId, cfg }) {
  const userRole = role || 'guest';
  const aclConfig = cfg.acl || {};
  
  if (!aclConfig.roles) {
    // No ACL config -> allow by default
    return true;
  }
  
  const roleConfig = aclConfig.roles[userRole];
  if (!roleConfig) {
    // Role not defined -> deny by default
    console.warn(`[rbac] Role ${userRole} not defined in ACL, denying capability ${capabilityId}`);
    return false;
  }
  
  const allowPatterns = roleConfig.allow_capabilities || [];
  const denyPatterns = roleConfig.deny_capabilities || [];
  
  // DENY-FIRST semantics:
  // 1. If any deny pattern matches → DENY
  for (const pattern of denyPatterns) {
    if (matchCapabilityPattern(capabilityId, pattern)) {
      return false;
    }
  }
  
  // 2. If no deny matches, check allow patterns
  // If any allow pattern matches → ALLOW
  for (const pattern of allowPatterns) {
    if (matchCapabilityPattern(capabilityId, pattern)) {
      return true;
    }
  }
  
  // 3. No allow match → DENY by default
  return false;
}

/**
 * Match capability ID against pattern
 * Supports:
 * - Exact match: "lights.set"
 * - Wildcard all: "*"
 * - Prefix wildcard: "lights.*" (matches lights.get, lights.set, etc.)
 * - Suffix wildcard: "*.set" (matches lights.set, wifi.set, etc.)
 * 
 * @param {string} capabilityId - Capability ID to check
 * @param {string} pattern - Pattern from ACL config
 * @returns {boolean} True if matches
 */
function matchCapabilityPattern(capabilityId, pattern) {
  // Wildcard all
  if (pattern === '*') {
    return true;
  }
  
  // Exact match
  if (pattern === capabilityId) {
    return true;
  }
  
  // Prefix wildcard: "lights.*"
  if (pattern.endsWith('.*')) {
    const prefix = pattern.slice(0, -2); // Remove ".*"
    return capabilityId.startsWith(prefix + '.');
  }
  
  // Suffix wildcard: "*.set"
  if (pattern.startsWith('*.')) {
    const suffix = pattern.slice(2); // Remove "*."
    return capabilityId.endsWith('.' + suffix);
  }
  
  return false;
}

