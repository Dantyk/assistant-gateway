// @ts-check
/**
 * Short-lived in-memory store for pending confirmations.
 * Stores capability, args, and context for operations requiring user confirmation.
 * 
 * Security: Never store sensitive data (passwords, tokens) in pending cache.
 * Use this only for capability metadata and non-sensitive args.
 * 
 * @module core/confirm/pending-store
 */

import { log } from '../../utils/logger.mjs';

const logger = {
  /** @param {...any} args */
  debug: (...args) => log('[pending-store]', ...args),
  /** @param {...any} args */
  warn: (...args) => console.warn('[pending-store]', ...args)
};

/**
 * @typedef {Object} PendingPayload
 * @property {string} capability - Capability identifier (e.g., "openwrt.wifi.password")
 * @property {Object} args - Tool call arguments (sanitized, no secrets)
 * @property {Object} ctx - Request context (actor, role, ip) without sensitive fields
 * @property {number} expiresAt - Unix timestamp (ms) when entry expires
 * @property {string} [correlationId] - Request correlation ID
 * @property {string} [userInput] - Original user input for re-execution
 */

/** @type {Map<string, PendingPayload>} */
const store = new Map();

/**
 * Default TTL for pending confirmations (2 minutes)
 */
const DEFAULT_TTL_MS = 120_000;

/**
 * Store a pending confirmation request.
 * @param {string} requestId - Unique request identifier (UUID)
 * @param {Omit<PendingPayload, 'expiresAt'>} payload - Payload to store (capability, args, ctx)
 * @param {number} [ttlMs=120000] - Time-to-live in milliseconds (default: 2 minutes)
 * @returns {void}
 */
export function putPending(requestId, payload, ttlMs = DEFAULT_TTL_MS) {
  if (!requestId || typeof requestId !== 'string') {
    throw new Error('requestId must be a non-empty string');
  }
  
  if (!payload?.capability) {
    throw new Error('payload.capability is required');
  }
  
  const expiresAt = Date.now() + ttlMs;
  
  store.set(requestId, {
    ...payload,
    expiresAt
  });
  
  logger.debug('Stored pending confirmation', {
    requestId,
    capability: payload.capability,
    expiresAt: new Date(expiresAt).toISOString(),
    ttlMs
  });
}

/**
 * Retrieve a pending confirmation request.
 * Returns null if not found or expired.
 * @param {string} requestId - Unique request identifier
 * @returns {PendingPayload | null}
 */
export function getPending(requestId) {
  if (!requestId || typeof requestId !== 'string') {
    return null;
  }
  
  const entry = store.get(requestId);
  
  if (!entry) {
    logger.debug('Pending confirmation not found', { requestId });
    return null;
  }
  
  // Check expiration
  if (Date.now() > entry.expiresAt) {
    logger.debug('Pending confirmation expired', {
      requestId,
      expiredAt: new Date(entry.expiresAt).toISOString()
    });
    store.delete(requestId);
    return null;
  }
  
  logger.debug('Retrieved pending confirmation', {
    requestId,
    capability: entry.capability
  });
  
  return entry;
}

/**
 * Delete a pending confirmation request.
 * @param {string} requestId - Unique request identifier
 * @returns {boolean} True if entry was deleted, false if not found
 */
export function deletePending(requestId) {
  if (!requestId || typeof requestId !== 'string') {
    return false;
  }
  
  const existed = store.has(requestId);
  store.delete(requestId);
  
  if (existed) {
    logger.debug('Deleted pending confirmation', { requestId });
  }
  
  return existed;
}

/**
 * Garbage collection: remove expired entries.
 * Should be called periodically (e.g., every 30 seconds).
 * @returns {number} Number of entries removed
 */
export function gc() {
  const now = Date.now();
  let removed = 0;
  
  for (const [requestId, entry] of store.entries()) {
    if (now > entry.expiresAt) {
      store.delete(requestId);
      removed++;
    }
  }
  
  if (removed > 0) {
    logger.debug('Garbage collected expired confirmations', {
      removed,
      remaining: store.size
    });
  }
  
  return removed;
}

/**
 * Get current store size (for monitoring/debugging).
 * @returns {number}
 */
export function size() {
  return store.size;
}

/**
 * Clear all pending confirmations (for testing only).
 * @returns {void}
 */
export function clear() {
  const count = store.size;
  store.clear();
  logger.warn('Cleared all pending confirmations', { count });
}
