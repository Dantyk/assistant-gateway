/**
 * Attribute-Based Access Control (ABAC) policy evaluation
 * Simplified enforcement: DENY > ALLOW > default-deny
 * Supports require_confirm obligation on ALLOW rules
 */

import ipaddr from 'ipaddr.js';

/**
 * Evaluate ABAC policies against request context
 * 
 * Enforcement logic:
 * 1. If ANY matching rule has deny:true → reject (reason: "deny_rule")
 * 2. Else if ANY matching rule has allow:true:
 *    - If ANY allowed rule has require_confirm:true and !ctx.confirmed → need_confirm
 *    - Else allow
 * 3. Else → default deny (reason: "default_deny")
 * 
 * @param {Array<Object>} policies - Array of policy definitions
 * @param {Object} ctx - Request context
 * @param {string} ctx.actor - User/actor ID
 * @param {string} ctx.role - Resolved role (admin, parent, guest, etc.)
 * @param {string} ctx.instanceId - Target instance ID
 * @param {string} ctx.capability - Capability ID (e.g., "lights.set")
 * @param {string} ctx.ip - Client IP address
 * @param {boolean} [ctx.confirmed] - User confirmed action (for require_confirm)
 * @param {Date} [ctx.now] - Current timestamp (for testing)
 * @returns {{ok: boolean, need_confirm?: boolean, reason?: string, details?: any}}
 */
export function evalPolicies(policies = [], ctx) {
  if (!policies || policies.length === 0) {
    return { ok: false, reason: 'default_deny' };
  }
  
  const matchingRules = [];
  
  for (let i = 0; i < policies.length; i++) {
    const p = policies[i];
    
    // Check if ALL specified attributes match
    if (!allConditionsMatch(p, ctx)) {
      continue;
    }
    
    matchingRules.push({ index: i, policy: p });
  }
  
  // Step 1: Check for ANY deny rule
  const denyRule = matchingRules.find(r => r.policy.deny === true);
  if (denyRule) {
    return {
      ok: false,
      reason: 'deny_rule',
      details: { policy: denyRule.policy.description, index: denyRule.index }
    };
  }
  
  // Step 2: Check for ANY allow rule
  const allowRules = matchingRules.filter(r => r.policy.allow === true);
  if (allowRules.length > 0) {
    // Check if any allowed rule requires confirmation
    const needsConfirm = allowRules.some(r => r.policy.require_confirm === true);
    
    if (needsConfirm && !ctx.confirmed) {
      return {
        ok: false,
        need_confirm: true,
        reason: 'need_confirm',
        details: { 
          policies: allowRules.map(r => r.policy.description),
          hint: 'User must explicitly confirm this action'
        }
      };
    }
    
    // All checks passed - allow
    return { ok: true };
  }
  
  // Step 3: No matching rules - default deny
  return {
    ok: false,
    reason: 'default_deny',
    details: { message: 'No policy explicitly allowed this action' }
  };
}

/**
 * Check if ALL specified policy conditions match the context
 * A rule matches only if ALL its specified attributes match (AND logic)
 * 
 * @private
 * @param {Object} policy - Policy rule
 * @param {Object} ctx - Request context
 * @returns {boolean} True if all specified conditions match
 */
function allConditionsMatch(policy, ctx) {
  // Role check (if specified)
  if (policy.roles && policy.roles.length > 0) {
    if (!policy.roles.includes(ctx.role)) {
      return false;
    }
  }
  
  // Actor check (if specified)
  if (policy.actors && policy.actors.length > 0) {
    if (!policy.actors.includes(ctx.actor)) {
      return false;
    }
  }
  
  // Instance check (if specified)
  if (policy.instances && policy.instances.length > 0) {
    if (!policy.instances.includes(ctx.instanceId)) {
      return false;
    }
  }
  
  // Capability check with glob matching (if specified)
  if (policy.capabilities && policy.capabilities.length > 0) {
    const capMatch = policy.capabilities.some(pattern => {
      return matchGlob(ctx.capability, pattern);
    });
    
    if (!capMatch) {
      return false;
    }
  }
  
  // IP/CIDR check (if specified)
  if (policy.ip_cidr && policy.ip_cidr.length > 0) {
    try {
      const clientAddr = ipaddr.process(ctx.ip);
      const ipMatch = policy.ip_cidr.some(cidr => {
        const [network, prefixLen] = cidr.split('/');
        const netAddr = ipaddr.process(network);
        return clientAddr.match(netAddr, parseInt(prefixLen, 10));
      });
      
      if (!ipMatch) {
        return false;
      }
    } catch (err) {
      return false; // Invalid IP = no match
    }
  }
  
  // Time window check (if specified)
  if (policy.time) {
    const now = ctx.now || new Date();
    const timeOk = isInTimeWindow(now, policy.time);
    
    if (!timeOk) {
      return false;
    }
  }
  
  // All specified conditions matched
  return true;
}

/**
 * Match capability ID against glob pattern
 * Supports:
 * - Exact: "lights.set"
 * - Wildcard all: "*"
 * - Prefix with dot: "lights.*" (matches lights.get, lights.set)
 * - Prefix without dot: "net_*" (matches net_list, net_block, etc.)
 * - Suffix: "*.set" (matches lights.set, wifi.set)
 * 
 * @private
 */
function matchGlob(capabilityId, pattern) {
  if (pattern === '*') return true;
  if (pattern === capabilityId) return true;
  
  // Prefix wildcard with dot: "lights.*"
  if (pattern.endsWith('.*')) {
    const prefix = pattern.slice(0, -2);
    return capabilityId.startsWith(prefix + '.');
  }
  
  // Prefix wildcard without dot: "net_*"
  if (pattern.endsWith('*') && !pattern.endsWith('.*')) {
    const prefix = pattern.slice(0, -1);
    return capabilityId.startsWith(prefix);
  }
  
  // Suffix wildcard: "*.set"
  if (pattern.startsWith('*.')) {
    const suffix = pattern.slice(2);
    return capabilityId.endsWith('.' + suffix);
  }
  
  return false;
}

/**
 * Check if current time is within allowed window
 * 
 * @private
 * @param {Date} now - Current time
 * @param {Object} window - {from: "08:00", to: "22:00"}
 * @returns {boolean}
 */
function isInTimeWindow(now, window) {
  if (!window.from || !window.to) return true;
  
  // Use UTC time to avoid timezone issues in multi-server environments
  const currentMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  const [fromH, fromM] = window.from.split(':').map(Number);
  const [toH, toM] = window.to.split(':').map(Number);
  
  const fromMinutes = fromH * 60 + fromM;
  const toMinutes = toH * 60 + toM;
  
  // Handle overnight windows (e.g., 22:00 - 06:00)
  if (toMinutes < fromMinutes) {
    return currentMinutes >= fromMinutes || currentMinutes <= toMinutes;
  }
  
  return currentMinutes >= fromMinutes && currentMinutes <= toMinutes;
}
