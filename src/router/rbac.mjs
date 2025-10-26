// src/router/rbac.mjs
// RBAC pre-filter: filtruje domény podľa auth.policies a ctx.role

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
 * Pre-filter: vráti len domény povolené pre danú rolu
 * @param {Array<Object>} domains - Pole domén z config.domains
 * @param {Object} authPolicies - config.auth.policies
 * @param {string} userRole - ID roly používateľa
 * @returns {Array<Object>} Filtrované domény
 */
export function filterEligibleDomains(domains, authPolicies, userRole) {
  if (!authPolicies?.enforcement || authPolicies.enforcement !== 'pre_filter') {
    // Enforcement vypnutý -> vráť všetky enabled domény
    return domains.filter(d => d.enabled !== false);
  }

  const domainPolicies = authPolicies.domains || {};

  return domains.filter(d => {
    if (d.enabled === false) return false;

    const policy = domainPolicies[d.name];
    if (!policy) {
      // Žiadna policy -> dovolené pre všetkých
      return true;
    }

    const allowRoles = policy.allow_roles || [];
    const denyRoles = policy.deny_roles || [];

    // Deny má prednosť
    if (denyRoles.includes(userRole)) {
      return false;
    }

    // Ak allow_roles je prázdne -> povolené pre všetkých (okrem deny)
    if (allowRoles.length === 0) {
      return true;
    }

    // Inak musí byť v allow_roles
    return allowRoles.includes(userRole);
  });
}

/**
 * Skontroluje či je inštancia povolená pre danú rolu
 * @param {string} instanceId - ID inštancie (napr. 'oh_home')
 * @param {Object} authPolicies - config.auth.policies
 * @param {string} userRole - ID roly
 * @returns {boolean}
 */
export function isInstanceAllowed(instanceId, authPolicies, userRole) {
  if (!authPolicies?.enforcement || authPolicies.enforcement !== 'pre_filter') {
    return true;
  }

  const instancePolicies = authPolicies.instances || {};
  const policy = instancePolicies[instanceId];

  if (!policy) {
    // Žiadna policy -> povolené
    return true;
  }

  const allowRoles = policy.allow_roles || [];
  if (allowRoles.length === 0) return true;

  return allowRoles.includes(userRole);
}

/**
 * NEW: Capability-based ACL check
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
