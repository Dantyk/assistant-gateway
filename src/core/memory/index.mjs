/**
 * Memory Module - Per-profile and overlay memory management
 * 
 * Exports:
 * - memory-store.mjs: Core storage functions
 * - memory-summarizer.mjs: LLM-based summarization
 */

export {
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
} from './memory-store.mjs';

export {
  summarizeEvents,
  summarizeIfNeeded
} from './memory-summarizer.mjs';

// Re-export defaults for convenience
export { default as memoryStore } from './memory-store.mjs';
export { default as memorySummarizer } from './memory-summarizer.mjs';
