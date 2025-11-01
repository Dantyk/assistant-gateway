/**
 * Memory Store - Wrapper over notes adapter for per-profile memory management
 * 
 * Provides hierarchical memory storage:
 * - Profile-level: Long-term memory tied to user profiles
 * - Overlay-level: Temporary memory for context overlays
 * 
 * Key structure:
 * - memory.{actor}.{profileId}.event.{timestamp}
 * - memory.{actor}.{profileId}.summary
 * - memory.{actor}.overlay.{overlayId}.event.{timestamp}
 * - memory.{actor}.overlay.{overlayId}.summary
 */

import crypto from 'node:crypto';

// ============================================================================
// Key Helpers
// ============================================================================

/**
 * Generate key prefix for profile events
 * @param {string} actor - Actor/user ID
 * @param {string} profileId - Profile ID (e.g., "smarthome", "intranet")
 * @returns {string} Key prefix
 */
export function profileEventPrefix(actor, profileId) {
  return `memory.${actor}.${profileId}.event.`;
}

/**
 * Generate key for profile summary
 * @param {string} actor - Actor/user ID
 * @param {string} profileId - Profile ID
 * @returns {string} Summary key
 */
export function profileSummaryKey(actor, profileId) {
  return `memory.${actor}.${profileId}.summary`;
}

/**
 * Generate key prefix for overlay events
 * @param {string} actor - Actor/user ID
 * @param {string} overlayId - Overlay ID
 * @returns {string} Key prefix
 */
export function overlayEventPrefix(actor, overlayId) {
  return `memory.${actor}.overlay.${overlayId}.event.`;
}

/**
 * Generate key for overlay summary
 * @param {string} actor - Actor/user ID
 * @param {string} overlayId - Overlay ID
 * @returns {string} Summary key
 */
export function overlaySummaryKey(actor, overlayId) {
  return `memory.${actor}.overlay.${overlayId}.summary`;
}

// ============================================================================
// PII Redaction (Basic)
// ============================================================================

/**
 * Redact PII from text if enabled in config
 * @param {string} text - Input text
 * @param {object} cfg - Config object
 * @returns {string} Redacted text
 */
function redactPII(text, cfg) {
  if (!cfg?.memory?.redact_pii) {
    return text;
  }
  
  // Basic PII patterns (extend as needed)
  let redacted = text;
  
  // Email addresses
  redacted = redacted.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g, '[EMAIL]');
  
  // Phone numbers (Slovak/International)
  redacted = redacted.replace(/\b(\+421|00421)?\s?\d{3}\s?\d{3}\s?\d{3}\b/g, '[PHONE]');
  
  // IP addresses (optional, depending on privacy requirements)
  if (cfg?.memory?.redact_ips) {
    redacted = redacted.replace(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g, '[IP]');
  }
  
  return redacted;
}

// ============================================================================
// Content Hashing (for deduplication)
// ============================================================================

/**
 * Generate content hash for deduplication
 * @param {string} text - Text content
 * @returns {string} SHA256 hash (hex)
 */
function contentHash(text) {
  return crypto.createHash('sha256').update(text.trim()).digest('hex').substring(0, 16);
}

// ============================================================================
// Memory Store Functions
// ============================================================================

/**
 * Append event to profile or overlay memory
 * @param {object} params
 * @param {string} params.actor - Actor/user ID
 * @param {string} [params.profileId] - Profile ID (required if no overlayId)
 * @param {string} [params.overlayId] - Overlay ID (optional)
 * @param {string} params.text - Event text
 * @param {string[]} [params.tags] - Additional tags
 * @param {object} params.cfg - Config object
 * @param {string} params.notesInstanceId - Notes instance ID (default: 'global_notes')
 * @returns {Promise<object>} Result
 */
export async function appendEvent({ actor, profileId, overlayId, text, tags = [], cfg, notesInstanceId = 'global_notes' }) {
  if (!actor) throw new Error('actor is required');
  if (!profileId && !overlayId) throw new Error('profileId or overlayId is required');
  
  // Apply PII redaction
  const redactedText = redactPII(text, cfg);
  
  // Generate key
  const timestamp = Date.now();
  const prefix = overlayId 
    ? overlayEventPrefix(actor, overlayId)
    : profileEventPrefix(actor, profileId);
  const key = `${prefix}${timestamp}`;
  
  // Build tags
  const eventTags = [
    'memory',
    overlayId ? `overlay:${overlayId}` : `profile:${profileId}`,
    `actor:${actor}`,
    ...tags
  ];
  
  // Store via notes adapter through dispatcher
  const { dispatchToolCall } = await import('../exec/dispatcher.mjs');
  const result = await dispatchToolCall({
    plugin: 'notes',
    instance: notesInstanceId,
    op: 'note_set',
    args: {
      key,
      value: redactedText,
      tags: eventTags
    },
    _internal: true  // Bypass ABAC for internal memory operations
  },
      _internal: true
    }, cfg);
  
  if (!result.ok) {
    throw new Error(`Failed to store event: ${result.error}`);
  }
  
  return {
    key,
    timestamp,
    hash: contentHash(redactedText),
    ...result
  };
}

/**
 * Get recent events from profile or overlay
 * @param {object} params
 * @param {string} params.actor - Actor/user ID
 * @param {string} [params.profileId] - Profile ID
 * @param {string} [params.overlayId] - Overlay ID
 * @param {number} [params.limit] - Max number of events (default: 10)
 * @param {object} params.cfg - Config object
 * @param {string} params.notesInstanceId - Notes instance ID (default: 'global_notes')
 * @returns {Promise<Array>} Recent events
 */
export async function getRecents({ actor, profileId, overlayId, limit = 10, cfg, notesInstanceId = 'global_notes' }) {
  if (!actor) throw new Error('actor is required');
  if (!profileId && !overlayId) throw new Error('profileId or overlayId is required');
  
  const prefix = overlayId
    ? overlayEventPrefix(actor, overlayId)
    : profileEventPrefix(actor, profileId);
  
  const { dispatchToolCall } = await import('../exec/dispatcher.mjs');
  const result = await dispatchToolCall({
    plugin: 'notes',
    instance: notesInstanceId,
    op: 'notes_search',
    args: {
      prefix,
      limit,
      order: 'desc'
    },
    _internal: true  // Bypass ABAC for internal memory operations
  },
      _internal: true
    }, cfg);
  
  if (!result.ok) {
    throw new Error(`Failed to get recents: ${result.error}`);
  }
  
  return result?.notes || [];
}

/**
 * Semantic search in profile or overlay memory
 * @param {object} params
 * @param {string} params.actor - Actor/user ID
 * @param {string} [params.profileId] - Profile ID
 * @param {string} [params.overlayId] - Overlay ID
 * @param {string} params.query - Search query
 * @param {number} [params.topK] - Top K results (default: 5)
 * @param {number} [params.minScore] - Minimum similarity score (default: 0.3)
 * @param {object} params.cfg - Config object
 * @param {string} params.notesInstanceId - Notes instance ID (default: 'global_notes')
 * @returns {Promise<Array>} Search results with scores
 */
export async function semanticSearch({ actor, profileId, overlayId, query, topK = 5, minScore = 0.3, cfg, notesInstanceId = 'global_notes' }) {
  if (!actor) throw new Error('actor is required');
  if (!profileId && !overlayId) throw new Error('profileId or overlayId is required');
  if (!query) throw new Error('query is required');
  
  const prefix = overlayId
    ? overlayEventPrefix(actor, overlayId)
    : profileEventPrefix(actor, profileId);
  
  const { dispatchToolCall } = await import('../exec/dispatcher.mjs');
  const result = await dispatchToolCall({
    plugin: 'notes',
    instance: notesInstanceId,
    op: 'notes_semantic_search',
    args: {
      query,
      prefix,
      topK,
      minScore
    },
    _internal: true  // Bypass ABAC for internal memory operations
  },
      _internal: true
    }, cfg);
  
  if (!result.ok) {
    throw new Error(`Failed to semantic search: ${result.error}`);
  }
  
  return result?.results || [];
}

/**
 * Get profile or overlay summary
 * @param {object} params
 * @param {string} params.actor - Actor/user ID
 * @param {string} [params.profileId] - Profile ID
 * @param {string} [params.overlayId] - Overlay ID
 * @param {object} params.cfg - Config object
 * @param {string} params.notesInstanceId - Notes instance ID (default: 'global_notes')
 * @returns {Promise<string|null>} Summary text or null
 */
export async function getSummary({ actor, profileId, overlayId, cfg, notesInstanceId = 'global_notes' }) {
  if (!actor) throw new Error('actor is required');
  if (!profileId && !overlayId) throw new Error('profileId or overlayId is required');
  
  const key = overlayId
    ? overlaySummaryKey(actor, overlayId)
    : profileSummaryKey(actor, profileId);
  
  try {
    const { dispatchToolCall } = await import('../exec/dispatcher.mjs');
    const result = await dispatchToolCall({
      plugin: 'notes',
      instance: notesInstanceId,
      op: 'note_get',
      args: { key },
      _internal: true  // Bypass ABAC for internal memory operations
    },
      _internal: true
    }, cfg);
    
    if (!result.ok) {
      // Key not found is OK
      if (result.error?.includes('not found')) {
        return null;
      }
      throw new Error(`Failed to get summary: ${result.error}`);
    }
    
    return result?.value || result?.record?.value || null;
  } catch (error) {
    // Key not found is OK
    if (error.message?.includes('not found')) {
      return null;
    }
    throw error;
  }
}

/**
 * Set profile or overlay summary
 * @param {object} params
 * @param {string} params.actor - Actor/user ID
 * @param {string} [params.profileId] - Profile ID
 * @param {string} [params.overlayId] - Overlay ID
 * @param {string} params.text - Summary text
 * @param {object} params.cfg - Config object
 * @param {string} params.notesInstanceId - Notes instance ID (default: 'global_notes')
 * @returns {Promise<object>} Result
 */
export async function setSummary({ actor, profileId, overlayId, text, cfg, notesInstanceId = 'global_notes' }) {
  if (!actor) throw new Error('actor is required');
  if (!profileId && !overlayId) throw new Error('profileId or overlayId is required');
  if (!text) throw new Error('text is required');
  
  const key = overlayId
    ? overlaySummaryKey(actor, overlayId)
    : profileSummaryKey(actor, profileId);
  
  const { dispatchToolCall } = await import('../exec/dispatcher.mjs');
  const result = await dispatchToolCall({
    plugin: 'notes',
    instance: notesInstanceId,
    op: 'note_set',
    args: {
      key,
      value: text,
      tags: [
        'memory',
        'summary',
        overlayId ? `overlay:${overlayId}` : `profile:${profileId}`,
        `actor:${actor}`
      ]
    }
  },
      _internal: true
    }, cfg);
  
  if (!result.ok) {
    throw new Error(`Failed to set summary: ${result.error}`);
  }
  
  return result;
}

/**
 * Count events in profile or overlay
 * @param {object} params
 * @param {string} params.actor - Actor/user ID
 * @param {string} [params.profileId] - Profile ID
 * @param {string} [params.overlayId] - Overlay ID
 * @param {object} params.cfg - Config object
 * @param {string} params.notesInstanceId - Notes instance ID (default: 'global_notes')
 * @returns {Promise<number>} Event count
 */
export async function countEvents({ actor, profileId, overlayId, cfg, notesInstanceId = 'global_notes' }) {
  if (!actor) throw new Error('actor is required');
  if (!profileId && !overlayId) throw new Error('profileId or overlayId is required');
  
  const prefix = overlayId
    ? overlayEventPrefix(actor, overlayId)
    : profileEventPrefix(actor, profileId);
  
  const { dispatchToolCall } = await import('../exec/dispatcher.mjs');
  const result = await dispatchToolCall({
    plugin: 'notes',
    instance: notesInstanceId,
    op: 'notes_search',
    args: {
      prefix,
      limit: 10000 // Large limit to count all
    }
  },
      _internal: true
    }, cfg);
  
  if (!result.ok) {
    throw new Error(`Failed to count events: ${result.error}`);
  }
  
  return result?.notes?.length || 0;
}

/**
 * Prune profile events to keep only recent N events
 * @param {object} params
 * @param {string} params.actor - Actor/user ID
 * @param {string} [params.profileId] - Profile ID
 * @param {string} [params.overlayId] - Overlay ID
 * @param {number} params.keep - Number of events to keep
 * @param {object} params.cfg - Config object
 * @param {string} params.notesInstanceId - Notes instance ID (default: 'global_notes')
 * @returns {Promise<object>} Result with deleted count
 */
export async function pruneKeepLast({ actor, profileId, overlayId, keep, cfg, notesInstanceId = 'global_notes' }) {
  if (!actor) throw new Error('actor is required');
  if (!profileId && !overlayId) throw new Error('profileId or overlayId is required');
  if (!keep || keep < 1) throw new Error('keep must be >= 1');
  
  const prefix = overlayId
    ? overlayEventPrefix(actor, overlayId)
    : profileEventPrefix(actor, profileId);
  
  // Get all events sorted by key (timestamp) ascending
  const { dispatchToolCall } = await import('../exec/dispatcher.mjs');
  const result = await dispatchToolCall({
    plugin: 'notes',
    instance: notesInstanceId,
    op: 'notes_search',
    args: {
      prefix,
      limit: 10000,
      order: 'asc'
    }
  },
      _internal: true
    }, cfg);
  
  if (!result.ok) {
    throw new Error(`Failed to list events for pruning: ${result.error}`);
  }
  
  const allEvents = result?.notes || [];
  const toDelete = allEvents.length > keep ? allEvents.slice(0, allEvents.length - keep) : [];
  
  let deleted = 0;
  for (const event of toDelete) {
    try {
      const delResult = await dispatchToolCall({
        plugin: 'notes',
        instance: notesInstanceId,
        op: 'note_delete',
        args: { key: event.key }
      },
      _internal: true
    }, cfg);
      
      if (delResult.ok) deleted++;
    } catch (error) {
      console.warn(`[memory-store] Failed to delete ${event.key}:`, error.message);
    }
  }
  
  return {
    total: allEvents.length,
    kept: allEvents.length - deleted,
    deleted
  };
}

/**
 * Clear all events from profile or overlay
 * @param {object} params
 * @param {string} params.actor - Actor/user ID
 * @param {string} [params.profileId] - Profile ID
 * @param {string} [params.overlayId] - Overlay ID
 * @param {object} params.cfg - Config object
 * @param {string} params.notesInstanceId - Notes instance ID (default: 'global_notes')
 * @returns {Promise<object>} Result with deleted count
 */
export async function clearEvents({ actor, profileId, overlayId, cfg, notesInstanceId = 'global_notes' }) {
  if (!actor) throw new Error('actor is required');
  if (!profileId && !overlayId) throw new Error('profileId or overlayId is required');
  
  const prefix = overlayId
    ? overlayEventPrefix(actor, overlayId)
    : profileEventPrefix(actor, profileId);
  
  const { dispatchToolCall } = await import('../exec/dispatcher.mjs');
  const result = await dispatchToolCall({
    plugin: 'notes',
    instance: notesInstanceId,
    op: 'notes_search',
    args: {
      prefix,
      limit: 10000
    }
  },
      _internal: true
    }, cfg);
  
  if (!result.ok) {
    throw new Error(`Failed to list events for clearing: ${result.error}`);
  }
  
  const allEvents = result?.notes || [];
  let deleted = 0;
  
  for (const event of allEvents) {
    try {
      const delResult = await dispatchToolCall({
        plugin: 'notes',
        instance: notesInstanceId,
        op: 'note_delete',
        args: { key: event.key }
      },
      _internal: true
    }, cfg);
      
      if (delResult.ok) deleted++;
    } catch (error) {
      console.warn(`[memory-store] Failed to delete ${event.key}:`, error.message);
    }
  }
  
  return { deleted };
}

export default {
  // Key helpers
  profileEventPrefix,
  profileSummaryKey,
  overlayEventPrefix,
  overlaySummaryKey,
  
  // Core functions
  appendEvent,
  getRecents,
  semanticSearch,
  getSummary,
  setSummary,
  countEvents,
  pruneKeepLast,
  clearEvents,
  
  // Utils
  contentHash
};

