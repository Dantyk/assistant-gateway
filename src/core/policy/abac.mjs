/**
 * Attribute-Based Access Control (ABAC) policy evaluation
 * Fine-grained access control beyond role-based permissions
 */

import ipaddr from 'ipaddr.js';

/**
 * Evaluate ABAC policies against request context
 * All conditions in a policy must pass (AND logic)
 * Returns first failing policy or success
 * 
 * @param {Array<Object>} policies - Array of policy definitions
 * @param {Object} ctx - Request context
 * @param {string} ctx.actor - User/actor ID
 * @param {string} ctx.role - Resolved role (admin, parent, guest, etc.)
 * @param {string} ctx.instanceId - Target instance ID
 * @param {string} ctx.capability - Capability ID (e.g., "lights.set")
 * @param {string} ctx.ip - Client IP address
 * @param {Date} [ctx.now] - Current timestamp (for testing)
 * @returns {{ok: boolean, reason?: string, policy?: number}} Result with failure reason
 */
export function evalPolicies(policies = [], ctx) {
  if (!policies || policies.length === 0) {
    // No policies = allow by default
    return { ok: true };
  }
  
  for (let i = 0; i < policies.length; i++) {
    const p = policies[i];
    const conditionsMatch = checkPolicyConditions(p, ctx);
    
    // If conditions don't match, skip to next policy
    if (!conditionsMatch.match) {
      continue;
    }
    
    // Conditions match - check allow/deny
    if (p.allow) {
      // Policy explicitly allows - grant access
      return { ok: true };
    }
    
    if (p.deny) {
      // Policy explicitly denies - reject access
      return { 
        ok: false, 
        reason: conditionsMatch.reason || 'policy_denied',
        policy: i,
        details: conditionsMatch.details || { policy: p.description }
      };
    }
  }
  
  // No matching policy - default deny
  return { 
    ok: false, 
    reason: 'no_matching_policy',
    details: { message: 'No policy matched the request' }
  };
}

/**
 * Check if all policy conditions match the context
 * Returns {match: true} if all conditions pass, {match: false, reason, details} otherwise
 * @private
 */
function checkPolicyConditions(policy, ctx) {
  // 1) Role check
  if (policy.roles && policy.roles.length > 0) {
    if (!policy.roles.includes(ctx.role)) {
      return { 
        match: false, 
        reason: 'role_denied',
        details: { required: policy.roles, actual: ctx.role }
      };
    }
  }
  
  // 2) Actor check (exact match)
  if (policy.actors && policy.actors.length > 0) {
    if (!policy.actors.includes(ctx.actor)) {
      return { 
        match: false, 
        reason: 'actor_denied',
        details: { allowed: policy.actors, actual: ctx.actor }
      };
    }
  }
  
  // 3) Instance check
  if (policy.instances && policy.instances.length > 0) {
    if (!policy.instances.includes(ctx.instanceId)) {
      return { 
        match: false, 
        reason: 'instance_denied',
        details: { allowed: policy.instances, actual: ctx.instanceId }
      };
    }
  }
  
  // 4) Capability check (supports wildcards: "lights.*", "*.set")
  if (policy.capabilities && policy.capabilities.length > 0) {
    const capMatch = policy.capabilities.some(pattern => {
      return matchCapabilityPattern(ctx.capability, pattern);
    });
    
    if (!capMatch) {
      return { 
        match: false, 
        reason: 'capability_denied',
        details: { allowed: policy.capabilities, actual: ctx.capability }
      };
    }
  }
  
  // 5) IP/CIDR check
  if (policy.ip_cidr && policy.ip_cidr.length > 0) {
    try {
      const clientAddr = ipaddr.process(ctx.ip);
      const ipMatch = policy.ip_cidr.some(cidr => {
        const [network, prefixLen] = cidr.split('/');
        const netAddr = ipaddr.process(network);
        return clientAddr.match(netAddr, parseInt(prefixLen, 10));
      });
      
      if (!ipMatch) {
        return { 
          match: false, 
          reason: 'ip_denied',
          details: { allowed: policy.ip_cidr, actual: ctx.ip }
        };
      }
    } catch (err) {
      console.error('[abac] IP parsing failed:', err.message, ctx.ip);
      return { 
        match: false, 
        reason: 'ip_invalid',
        details: { error: err.message, ip: ctx.ip }
      };
    }
  }
  
  // 6) Time window check (optional)
  if (policy.time) {
    const now = ctx.now || new Date();
    const timeOk = checkTimeWindow(now, policy.time);
    
    if (!timeOk) {
      return { 
        match: false, 
        reason: 'time_denied',
        details: { 
          window: policy.time, 
          current: now.toISOString().substring(11, 16) // HH:MM
        }
      };
    }
  }
  
  // All conditions passed
  return { match: true };
}

/**
 * Match capability ID against pattern
 * Supports:
 * - Exact: "lights.set"
 * - Wildcard all: "*"
 * - Prefix with dot: "lights.*" (matches lights.get, lights.set)
 * - Prefix without dot: "net_*" (matches net_list, net_block, etc.)
 * - Suffix: "*.set" (matches lights.set, wifi.set)
 */
function matchCapabilityPattern(capabilityId, pattern) {
  if (pattern === '*') return true;
  if (pattern === capabilityId) return true;
  
  // Prefix with dot: "lights.*"
  if (pattern.endsWith('.*')) {
    const prefix = pattern.slice(0, -2);
    return capabilityId.startsWith(prefix + '.');
  }
  
  // Prefix without dot: "net_*"
  if (pattern.endsWith('*') && !pattern.endsWith('.*')) {
    const prefix = pattern.slice(0, -1);
    return capabilityId.startsWith(prefix);
  }
  
  // Suffix: "*.set"
  if (pattern.startsWith('*.')) {
    const suffix = pattern.slice(2);
    return capabilityId.endsWith('.' + suffix);
  }
  
  return false;
}

/**
 * Check if current time is within allowed window
 * @param {Date} now - Current time
 * @param {Object} window - {from: "08:00", to: "22:00"}
 * @returns {boolean}
 */
function checkTimeWindow(now, window) {
  if (!window.from || !window.to) return true;
  
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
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
