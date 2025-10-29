// src/core/router/profile-resolver.mjs
// Profile stack resolution and profile selection logic

import { ProfileCache } from '../auth/profile-cache.mjs';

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
  
  // Use domain signals if present (backward compat)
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
  
  // Fallback: simple heuristics
  if (/\b(svetlo|roleta|žalúzia|scéna|teplota|termostat|climate|light|blind)/i.test(t)) {
    return 'smarthome';
  }
  
  if (/\b(wifi|ssid|firewall|dhcp|router|zariadeni|device|block|quota)/i.test(t)) {
    return 'intranet';
  }
  
  if (/\b(poznámk|note|ulož|zapamätaj|remember)/i.test(t)) {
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

export {
  resolveProfileStack as default
};
