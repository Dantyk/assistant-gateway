// src/core/router/profile-resolver.mjs
// Profile stack resolution and profile selection logic

import { ProfileCache } from '../auth/profile-cache.mjs';
import { normalizeForMatching } from '../../utils/text-normalize.mjs';

// Global profile cache instance (15s TTL, 100 max entries)
const profileCache = new ProfileCache({ maxSize: 100, ttl: 15000 });

/**
 * @typedef {Object} ProfileStack
 * @property {Object} primary - Primary active profile
 * @property {Object} global - Global fallback profile
 */

/**
 * @typedef {Object} ProfileResolution
 * @property {Object|null} profile - Resolved profile object
 * @property {string} source - Resolution source: "explicit"|"adapter_hint"|"llm"|"keyword"|"last"|"default"
 * @property {number} confidence - Confidence score in [0,1]
 */

/**
 * Confidence scores for each resolution source
 */
const SOURCE_CONFIDENCE = {
  explicit: 1.0,      // User explicitly requested profile switch
  adapter_hint: 0.9,  // Adapter provides strong hint
  llm: 0.7,           // LLM-based inference
  keyword: 0.5,       // Keyword/signal matching
  last: 0.35,         // Last used profile (cached)
  default: 0.2        // Default/global fallback
};

/**
 * Get guaranteed profile stack with global fallback
 * Ensures both primary and global are valid profile objects
 * 
 * @param {Object} primaryProfile - Primary profile (can be null)
 * @param {Array} profiles - All profiles from config
 * @returns {ProfileStack} Valid stack with { primary, global }
 */
function getProfileStack(primaryProfile, profiles) {
  const globalProfile = profiles.find(p => p.id === 'global') || {
    id: 'global',
    prefer_tags: ['global'],
    prompt_fragments: []
  };
  
  if (!primaryProfile || !primaryProfile.id) {
    // No primary → use global for both
    return {
      primary: globalProfile,
      global: globalProfile
    };
  }
  
  // Valid primary exists
  const stack = { primary: primaryProfile, global: null };
  
  if (primaryProfile.id === 'global') {
    // Primary is already global
    stack.global = globalProfile;
  } else {
    // Resolve fallback chain
    const fallbackId = primaryProfile.fallback_profile || 'global';
    const fallbackProfile = profiles.find(p => p.id === fallbackId);
    
    if (fallbackProfile && fallbackProfile.id !== primaryProfile.id) {
      stack.global = fallbackProfile;
    } else {
      stack.global = globalProfile;
    }
  }
  
  return stack;
}

/**
 * Resolve active profile for user with metadata
 * Returns { profile, source, confidence }
 * 
 * @param {Object} params
 * @param {string} params.text - User input text
 * @param {string} params.user - User ID/actor
 * @param {Object} params.context - Context object { cfg, notesPlugin, ... }
 * @param {string} [params.adapterHint] - Optional adapter hint for profile inference
 * @returns {Promise<ProfileResolution>}
 */
export async function resolveActiveProfile({ text, user, context, adapterHint = null }) {
  const cfg = context.cfg || {};
  const notesPlugin = context.notesPlugin;
  const profiles = cfg.profiles || [];
  
  // 1. Try to load last used profile from notes
  const lastProfileId = await loadLastProfile(user, notesPlugin, cfg);
  
  // 2. Check if user wants to switch profile (explicit keywords)
  const requestedProfileId = detectProfileFromText(text, cfg);
  
  // 3. Determine primary profile with source tracking
  let primaryProfileId;
  let source;
  
  if (requestedProfileId && requestedProfileId !== lastProfileId) {
    // User explicitly requested a profile switch
    primaryProfileId = requestedProfileId;
    source = 'explicit';
    // Save for next time
    await saveLastProfile(user, primaryProfileId, notesPlugin);
  } else if (adapterHint) {
    // Adapter provides a hint (e.g., from candidate tags)
    const adapterProfile = findProfileByAdapter(adapterHint, profiles);
    if (adapterProfile) {
      primaryProfileId = adapterProfile.id;
      source = 'adapter_hint';
    } else if (lastProfileId) {
      primaryProfileId = lastProfileId;
      source = 'last';
    } else {
      primaryProfileId = detectProfileFromSignals(text, cfg) || 'global';
      source = primaryProfileId === 'global' ? 'default' : 'keyword';
    }
  } else if (lastProfileId) {
    // Use cached last profile
    primaryProfileId = lastProfileId;
    source = 'last';
  } else {
    // Detect from text keywords or fallback to global
    const detected = detectProfileFromSignals(text, cfg);
    if (detected) {
      primaryProfileId = detected;
      source = 'keyword';
    } else {
      primaryProfileId = 'global';
      source = 'default';
    }
  }
  
  // 4. Find profile object
  const profile = profiles.find(p => p.id === primaryProfileId);
  
  // 5. Calculate confidence
  const confidence = SOURCE_CONFIDENCE[source] || 0.2;
  
  return {
    profile: profile || null,
    source,
    confidence
  };
}

/**
 * Find profile that declares given adapter as default
 * @param {string} adapterId - Adapter ID
 * @param {Array} profiles - All profiles
 * @returns {Object|null} Matching profile or null
 */
function findProfileByAdapter(adapterId, profiles) {
  return profiles.find(p => p.default_adapter === adapterId) || null;
}
/**
 * Resolve profile stack for user
 * Returns [primary, global] with deduplication and cycle prevention
 * 
 * @param {Object} params
 * @param {string} params.text - User input text
 * @param {string} params.user - User ID/actor
 * @param {Object} params.context - Context object { cfg, notesPlugin, ... }
 * @returns {Promise<ProfileStack>}
 */
export async function resolveProfileStack({ text, user, context }) {
  const cfg = context.cfg || {};
  
  // Check cache first (use user + text hash as key for simplicity)
  const cacheKey = `${user}:${text.substring(0, 50)}`;
  const cached = profileCache.get(cacheKey);
  if (cached) {
    console.log(`[profile-resolver] Cache HIT for user=${user}`);
    return cached;
  }
  
  console.log(`[profile-resolver] Cache MISS for user=${user}`);
  
  // Use resolveActiveProfile to get primary with metadata
  const { profile: primaryProfile } = await resolveActiveProfile({ text, user, context });
  
  // Build profile stack with guaranteed valid fallback
  const profiles = cfg.profiles || [];
  const stack = getProfileStack(primaryProfile, profiles);
  
  // Cache the result
  profileCache.set(cacheKey, stack);
  
  return stack;
}

/**
 * Load last used profile from notes
 */
export async function loadLastProfile(user, notesPlugin, cfg) {
  if (!user || !notesPlugin) return null;
  
  try {
    const key = `profile.${user}.last_profile`;
    
    if (notesPlugin.operations?.note_get) {
      const result = await notesPlugin.operations.note_get({ key });
      return result?.value || null;
    }
    
    // Backward compat: try old domain cache key
    const oldKey = `profile.${user}.last_domain`;
    if (notesPlugin.operations?.note_get) {
      const oldResult = await notesPlugin.operations.note_get({ key: oldKey });
      if (oldResult?.value) {
        // Map old domain to new profile
        const profileId = mapDomainToProfile(oldResult.value, cfg);
        // Migrate to new key
        await saveLastProfile(user, profileId, notesPlugin);
        return profileId;
      }
    }
  } catch (error) {
    console.warn('[profile-resolver] Failed to load last profile:', error.message);
  }
  
  return null;
}

/**
 * Save last used profile to notes
 */
export async function saveLastProfile(user, profileId, notesPlugin) {
  if (!user || !notesPlugin || !profileId) return;
  
  try {
    const key = `profile.${user}.last_profile`;
    
    if (notesPlugin.operations?.note_set) {
      await notesPlugin.operations.note_set({
        key,
        value: profileId,
        metadata: { updated_at: new Date().toISOString() }
      });
    }
  } catch (error) {
    console.warn('[profile-resolver] Failed to save last profile:', error.message);
  }
}

/**
 * Detect explicit profile switch from text
 * e.g., "prepni na smart home", "switch to network mode"
 */
function detectProfileFromText(text, cfg) {
  const t = text.toLowerCase();
  
  // Explicit switch keywords
  if (!/\b(prepni|switch|zmena|change|prechod|go\s+to)\b/i.test(t)) {
    return null;
  }
  
  // Match profile names
  for (const profile of cfg.profiles || []) {
    const name = profile.name?.toLowerCase() || profile.id.toLowerCase();
    if (t.includes(name)) {
      return profile.id;
    }
    
    // Match by ID
    if (t.includes(profile.id)) {
      return profile.id;
    }
  }
  
  return null;
}

/**
 * Detect profile from text using signals (keywords/regex)
 * Backward compatible with old domain signals in config
 */
function detectProfileFromSignals(text, cfg) {
  const t = text.toLowerCase();
  
  // 1. Check if text mentions adapter ID explicitly
  // e.g. "pre kidsweb ukáž...", "na standardweb nastav...", "oh_home zapni..."
  const adapters = cfg.adapters || [];
  for (const adapter of adapters) {
    const adapterId = adapter.id?.toLowerCase();
    if (adapterId && t.includes(adapterId)) {
      // Find profile that has this adapter as default or in prefer_tags
      const profile = findProfileForAdapter(adapter.id, cfg);
      if (profile) {
        console.log(`[profile-resolver] Detected adapter "${adapter.id}" in text → profile "${profile.id}"`);
        return profile.id;
      }
    }
  }
  
  // 2. Use domain signals if present (backward compat)
  const domains = cfg.domains || [];
  
  for (const domain of domains) {
    const signals = domain.signals || {};
    
    // Check positive keywords
    const positiveKeywords = signals.keywords?.positive || [];
    if (positiveKeywords.some(kw => t.includes(String(kw).toLowerCase()))) {
      // Map domain name to profile ID
      return mapDomainToProfile(domain.name, cfg);
    }
    
    // Check regex patterns
    const regexPatterns = signals.regex || [];
    for (const pattern of regexPatterns) {
      try {
        if (new RegExp(pattern, 'i').test(t)) {
          return mapDomainToProfile(domain.name, cfg);
        }
      } catch (error) {
        console.warn(`[profile-resolver] Invalid regex pattern: ${pattern}`);
      }
    }
  }
  
  // Fallback: simple heuristics (diacritic-insensitive)
  const normalized = normalizeForMatching(text);
  
  if (/\b(svetlo|roleta|zaluzia|scena|teplota|termostat|climate|light|blind)/i.test(normalized)) {
    return 'smarthome';
  }
  
  if (/\b(wifi|ssid|firewall|dhcp|router|zariadeni|device|block|quota)/i.test(normalized)) {
    return 'intranet';
  }
  
  if (/\b(poznamk|note|uloz|zapamataj|remember)/i.test(normalized)) {
    return 'global'; // Notes are in global profile
  }
  
  return null;
}

/**
 * Map old domain name to new profile ID
 * Uses _legacy.domains_to_profiles mapping in config
 */
function mapDomainToProfile(domainName, cfg) {
  if (!domainName) return null;
  
  // Check legacy mapping
  const mapping = cfg._legacy?.domains_to_profiles || {};
  if (mapping[domainName]) {
    return mapping[domainName];
  }
  
  // Try exact match on profile ID
  const profiles = cfg.profiles || [];
  const exactMatch = profiles.find(p => p.id === domainName);
  if (exactMatch) return exactMatch.id;
  
  // Fuzzy match on name
  const fuzzyMatch = profiles.find(p => 
    p.name?.toLowerCase().includes(domainName.toLowerCase()) ||
    domainName.toLowerCase().includes(p.id.toLowerCase())
  );
  
  return fuzzyMatch?.id || null;
}

/**
 * Infer profile from candidate adapters when primary profile is unclear
 * Scores profiles by tag overlap with union of candidate tags
 * 
 * @param {Array} candidates - Candidate objects with tags and adapterId
 * @param {Object} cfg - Global config
 * @param {string} actor - User actor/ID
 * @param {string|null} lastProfileId - Last used profile ID (for tie-breaking)
 * @returns {Object|null} Inferred profile object or null
 */
export function inferProfileFromCandidates(candidates, cfg, actor, lastProfileId = null) {
  if (!candidates || candidates.length === 0) return null;
  
  // Build union of adapter tags from candidates
  const unionTags = new Set();
  for (const c of candidates) {
    const tags = c.tags || [];
    for (const t of tags) {
      unionTags.add(t);
    }
  }
  
  console.log(`[profile-resolver] Inferring profile from ${candidates.length} candidates, union tags:`, Array.from(unionTags));
  
  // Score each profile (except 'global') by overlap with unionTags
  let best = null;
  const profiles = cfg.profiles || [];
  
  for (const p of profiles) {
    if (p.id === 'global') continue; // Skip global profile
    
    const profileTags = new Set(p.prefer_tags || []);
    let overlap = 0;
    
    // Count tag overlap
    for (const t of profileTags) {
      if (unionTags.has(t)) {
        overlap++;
      }
    }
    
    // Tie-breaker: +1 if any candidate contains this profile's default_adapter
    const hasDefaultAdapter = candidates.some(c => c.adapterId === p.default_adapter);
    const base = overlap + (hasDefaultAdapter ? 1 : 0);
    
    // Prefer user's lastProfileId if scores are tied
    const tieBoost = (p.id === lastProfileId) ? 0.1 : 0;
    
    const score = base + tieBoost;
    
    console.log(`[profile-resolver]   Profile "${p.id}": overlap=${overlap}, hasDefaultAdapter=${hasDefaultAdapter}, score=${score}`);
    
    if (!best || score > best.score) {
      best = { profile: p, score };
    }
  }
  
  if (best && best.score > 0) {
    console.log(`[profile-resolver] Inferred profile: "${best.profile.id}" (score=${best.score})`);
    return best.profile;
  }
  
  console.log(`[profile-resolver] No profile inferred (no overlap)`);
  return null;
}

/**
 * Get last used profile ID for actor (for tie-breaking)
 * 
 * @param {string} actor - User actor/ID
 * @param {Object} notesPlugin - Notes plugin with operations
 * @returns {Promise<string|null>} Last profile ID or null
 */
export async function getLastProfileId(actor, notesPlugin) {
  if (!actor || !notesPlugin) return null;
  
  try {
    const key = `profile.${actor}.last_profile`;
    
    if (notesPlugin.operations?.note_get) {
      const r = await notesPlugin.operations.note_get({ key });
      return (r && r.value) || null;
    }
  } catch (error) {
    console.warn(`[profile-resolver] Failed to get last profile ID for ${actor}:`, error.message);
  }
  
  return null;
}

// ============================================================================
// OVERLAY PROFILES
// ============================================================================

/**
 * Resolve overlay stack with activation by keywords/regex and TTL enforcement
 * 
 * @param {string} actor - User actor/ID
 * @param {string} userInput - User input text
 * @param {Object} cfg - Global config
 * @param {Object} notesPlugin - Notes plugin
 * @returns {Promise<Array>} Array of active overlay profile objects
 */
export async function resolveOverlayStack(actor, userInput, cfg, notesPlugin) {
  if (!actor || !notesPlugin) return [];
  
  const profiles = cfg.profiles || [];
  const overlayProfiles = profiles.filter(p => p.type === 'overlay');
  
  if (overlayProfiles.length === 0) {
    return [];
  }
  
  // 1. Load current active overlays from notes
  let activeState = await loadActiveOverlays(actor, notesPlugin);
  const now = Date.now();
  
  // 2. Expire overlays by TTL
  activeState.overlays = activeState.overlays.filter(item => {
    const profile = overlayProfiles.find(p => p.id === item.id);
    if (!profile) return false;
    
    const ttl = profile.overlay?.ttl_seconds || 900;
    const elapsed = Math.floor((now - item.startedAt) / 1000);
    
    if (elapsed >= ttl) {
      console.log(`[overlay] Expired overlay "${item.id}" (${elapsed}s >= ${ttl}s TTL)`);
      return false;
    }
    
    return true;
  });
  
  // 3. Detect "end_keywords" in userInput -> remove those overlays
  const inputLower = userInput.toLowerCase();
  const inputNormalized = normalizeForMatching(userInput); // Diacritic-insensitive
  const toRemove = new Set();
  
  for (const item of activeState.overlays) {
    const profile = overlayProfiles.find(p => p.id === item.id);
    if (!profile) continue;
    
    const endKeywords = profile.overlay?.end_keywords || [];
    for (const kw of endKeywords) {
      const kwNormalized = normalizeForMatching(kw);
      if (inputNormalized.includes(kwNormalized)) {
        console.log(`[overlay] End keyword "${kw}" detected, removing overlay "${item.id}"`);
        toRemove.add(item.id);
        break;
      }
    }
  }
  
  activeState.overlays = activeState.overlays.filter(item => !toRemove.has(item.id));
  
  // 4. Detect new overlays by "auto_activate" (keywords/regex) + aliases
  const toActivate = new Set();
  
  for (const profile of overlayProfiles) {
    // Skip if already active
    if (activeState.overlays.some(item => item.id === profile.id)) {
      continue;
    }
    
    const autoActivate = profile.overlay?.auto_activate || [];
    const aliases = profile.overlay?.aliases || [];
    
    let matched = false;
    
    // Check aliases first (simple substring match, diacritic-insensitive)
    for (const alias of aliases) {
      const aliasNormalized = normalizeForMatching(alias);
      if (inputNormalized.includes(aliasNormalized)) {
        console.log(`[overlay] Alias "${alias}" detected, activating overlay "${profile.id}"`);
        matched = true;
        break;
      }
    }
    
    // Check auto_activate rules
    if (!matched) {
      for (const rule of autoActivate) {
        // Keywords rule (diacritic-insensitive)
        if (rule.keywords) {
          const hasKeyword = rule.keywords.some(kw => {
            const kwNormalized = normalizeForMatching(kw);
            return inputNormalized.includes(kwNormalized);
          });
          if (hasKeyword) {
            console.log(`[overlay] Auto-activate keyword matched, activating overlay "${profile.id}"`);
            matched = true;
            break;
          }
        }
        
        // Regex rule
        if (rule.regex) {
          try {
            const regex = new RegExp(rule.regex, 'i');
            if (regex.test(userInput)) {
              console.log(`[overlay] Auto-activate regex matched, activating overlay "${profile.id}"`);
              matched = true;
              break;
            }
          } catch (error) {
            console.warn(`[overlay] Invalid regex in profile "${profile.id}":`, error.message);
          }
        }
      }
    }
    
    if (matched) {
      toActivate.add(profile.id);
    }
  }
  
  // 5. Add newly activated overlays (append to end)
  for (const id of toActivate) {
    const profile = overlayProfiles.find(p => p.id === id);
    if (!profile) continue;
    
    const scope = profile.overlay?.scope || 'session';
    const ttl = profile.overlay?.ttl_seconds || 900;
    
    activeState.overlays.push({
      id,
      startedAt: now,
      ttl,
      scope
    });
  }
  
  // 6. Persist updated state back to notes
  activeState.updatedAt = now;
  await saveActiveOverlays(actor, activeState, notesPlugin);
  
  // 7. Return array of overlay profile objects (in activation order)
  const result = [];
  for (const item of activeState.overlays) {
    const profile = overlayProfiles.find(p => p.id === item.id);
    if (profile) {
      // Attach TTL info for telemetry
      const ttl = profile.overlay?.ttl_seconds || 900;
      const elapsed = Math.floor((now - item.startedAt) / 1000);
      result.push({
        ...profile,
        _ttlRemaining: Math.max(0, ttl - elapsed)
      });
    }
  }
  
  console.log(`[overlay] Active overlays: [${result.map(p => p.id).join(', ')}]`);
  return result;
}

/**
 * Activate overlay manually
 * 
 * @param {string} actor - User actor/ID
 * @param {string} overlayId - Overlay profile ID or alias
 * @param {Object} cfg - Global config
 * @param {Object} notesPlugin - Notes plugin
 * @returns {Promise<boolean>} True if activated
 */
export async function activateOverlay(actor, overlayId, cfg, notesPlugin) {
  if (!actor || !overlayId || !notesPlugin) return false;
  
  const profiles = cfg.profiles || [];
  
  // Find overlay by ID or alias
  const overlay = profiles.find(p => {
    if (p.type !== 'overlay') return false;
    if (p.id === overlayId) return true;
    
    const aliases = p.overlay?.aliases || [];
    return aliases.some(a => a.toLowerCase() === overlayId.toLowerCase());
  });
  
  if (!overlay) {
    console.warn(`[overlay] Unknown overlay ID or alias: "${overlayId}"`);
    return false;
  }
  
  // Load current state
  const state = await loadActiveOverlays(actor, notesPlugin);
  
  // Check if already active
  if (state.overlays.some(item => item.id === overlay.id)) {
    console.log(`[overlay] Overlay "${overlay.id}" already active`);
    return true;
  }
  
  // Add overlay
  const now = Date.now();
  const ttl = overlay.overlay?.ttl_seconds || 900;
  const scope = overlay.overlay?.scope || 'session';
  
  state.overlays.push({
    id: overlay.id,
    startedAt: now,
    ttl,
    scope
  });
  
  state.updatedAt = now;
  await saveActiveOverlays(actor, state, notesPlugin);
  
  console.log(`[overlay] Activated overlay "${overlay.id}" (TTL: ${ttl}s)`);
  return true;
}

/**
 * Deactivate overlay manually
 * 
 * @param {string} actor - User actor/ID
 * @param {string} overlayId - Overlay profile ID or alias
 * @param {Object} cfg - Global config
 * @param {Object} notesPlugin - Notes plugin
 * @returns {Promise<boolean>} True if deactivated
 */
export async function deactivateOverlay(actor, overlayId, cfg, notesPlugin) {
  if (!actor || !overlayId || !notesPlugin) return false;
  
  const profiles = cfg.profiles || [];
  
  // Find overlay by ID or alias
  const overlay = profiles.find(p => {
    if (p.type !== 'overlay') return false;
    if (p.id === overlayId) return true;
    
    const aliases = p.overlay?.aliases || [];
    return aliases.some(a => a.toLowerCase() === overlayId.toLowerCase());
  });
  
  if (!overlay) {
    console.warn(`[overlay] Unknown overlay ID or alias: "${overlayId}"`);
    return false;
  }
  
  // Load current state
  const state = await loadActiveOverlays(actor, notesPlugin);
  
  // Remove overlay
  const initialLength = state.overlays.length;
  state.overlays = state.overlays.filter(item => item.id !== overlay.id);
  
  if (state.overlays.length === initialLength) {
    console.log(`[overlay] Overlay "${overlay.id}" was not active`);
    return false;
  }
  
  state.updatedAt = Date.now();
  await saveActiveOverlays(actor, state, notesPlugin);
  
  console.log(`[overlay] Deactivated overlay "${overlay.id}"`);
  return true;
}

/**
 * Clear all active overlays
 * 
 * @param {string} actor - User actor/ID
 * @param {Object} notesPlugin - Notes plugin
 * @returns {Promise<number>} Number of overlays cleared
 */
export async function clearOverlays(actor, notesPlugin) {
  if (!actor || !notesPlugin) return 0;
  
  const state = await loadActiveOverlays(actor, notesPlugin);
  const count = state.overlays.length;
  
  if (count === 0) {
    console.log(`[overlay] No active overlays to clear`);
    return 0;
  }
  
  state.overlays = [];
  state.updatedAt = Date.now();
  await saveActiveOverlays(actor, state, notesPlugin);
  
  console.log(`[overlay] Cleared ${count} active overlays`);
  return count;
}

/**
 * Get active overlays (without processing)
 * 
 * @param {string} actor - User actor/ID
 * @param {Object} notesPlugin - Notes plugin
 * @returns {Promise<Array>} Array of { id, startedAt, ttl, scope }
 */
export async function getActiveOverlays(actor, notesPlugin) {
  if (!actor || !notesPlugin) return [];
  
  const state = await loadActiveOverlays(actor, notesPlugin);
  return state.overlays || [];
}

/**
 * Load active overlays state from notes
 * 
 * @param {string} actor - User actor/ID
 * @param {Object} notesPlugin - Notes plugin
 * @returns {Promise<Object>} State object { overlays: [], updatedAt: number }
 */
async function loadActiveOverlays(actor, notesPlugin) {
  const key = `profile.${actor}.overlay.active`;
  
  try {
    if (notesPlugin.operations?.note_get) {
      const result = await notesPlugin.operations.note_get({ key });
      if (result && result.value) {
        // Parse if stored as JSON string
        const value = typeof result.value === 'string' 
          ? JSON.parse(result.value) 
          : result.value;
        
        return {
          overlays: value.overlays || [],
          updatedAt: value.updatedAt || Date.now()
        };
      }
    }
  } catch (error) {
    console.warn(`[overlay] Failed to load active overlays for ${actor}:`, error.message);
  }
  
  // Default empty state
  return {
    overlays: [],
    updatedAt: Date.now()
  };
}

/**
 * Save active overlays state to notes
 * 
 * @param {string} actor - User actor/ID
 * @param {Object} state - State object { overlays: [], updatedAt: number }
 * @param {Object} notesPlugin - Notes plugin
 */
async function saveActiveOverlays(actor, state, notesPlugin) {
  const key = `profile.${actor}.overlay.active`;
  
  try {
    if (notesPlugin.operations?.note_set) {
      await notesPlugin.operations.note_set({
        key,
        value: JSON.stringify(state),
        metadata: { 
          updated_at: new Date().toISOString(),
          overlay_count: state.overlays.length
        }
      });
    }
  } catch (error) {
    console.warn(`[overlay] Failed to save active overlays for ${actor}:`, error.message);
  }
}

/**
 * Find profile that owns a specific adapter
 * Checks default_adapter and prefer_tags matching adapter tags
 * 
 * @param {string} adapterId - Adapter ID to find
 * @param {Object} cfg - Global config
 * @returns {Object|null} Profile object or null
 */
function findProfileForAdapter(adapterId, cfg) {
  const profiles = cfg.profiles || [];
  const adapters = cfg.adapters || [];
  
  // Find the adapter object
  const adapter = adapters.find(a => a.id === adapterId);
  if (!adapter) return null;
  
  // 1. Check if any profile has this as default_adapter
  for (const profile of profiles) {
    if (profile.default_adapter === adapterId) {
      return profile;
    }
  }
  
  // 2. Check if any profile's prefer_tags overlap with adapter tags
  const adapterTags = adapter.tags || [];
  if (adapterTags.length === 0) return null;
  
  let bestMatch = null;
  let maxOverlap = 0;
  
  for (const profile of profiles) {
    if (profile.id === 'global') continue; // Skip global
    
    const preferTags = profile.prefer_tags || [];
    const overlap = preferTags.filter(tag => adapterTags.includes(tag)).length;
    
    if (overlap > maxOverlap) {
      maxOverlap = overlap;
      bestMatch = profile;
    }
  }
  
  return maxOverlap > 0 ? bestMatch : null;
}

export {
  resolveProfileStack as default
};
