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
