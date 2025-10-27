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
  const notesPlugin = context.notesPlugin;
  
  // Check cache first (use user + text hash as key for simplicity)
  const cacheKey = `${user}:${text.substring(0, 50)}`;
  const cached = profileCache.get(cacheKey);
  if (cached) {
    console.log(`[profile-resolver] Cache HIT for user=${user}`);
    return cached;
  }
  
  console.log(`[profile-resolver] Cache MISS for user=${user}`);
  
  // 1. Try to load last used profile from notes
  const lastProfile = await loadLastProfile(user, notesPlugin, cfg);
  
  // 2. Check if user wants to switch profile (explicit keywords)
  const requestedProfile = detectProfileFromText(text, cfg);
  
  // 3. Determine primary profile
  let primaryProfileId;
  
  if (requestedProfile && requestedProfile !== lastProfile) {
    // User explicitly requested a profile switch
    primaryProfileId = requestedProfile;
    // Save for next time
    await saveLastProfile(user, primaryProfileId, notesPlugin);
  } else if (lastProfile) {
    // Use cached last profile
    primaryProfileId = lastProfile;
  } else {
    // Detect from text keywords or fallback to global
    primaryProfileId = detectProfileFromSignals(text, cfg) || 'global';
  }
  
  // 4. Build profile stack with guaranteed valid fallback
  const profiles = cfg.profiles || [];
  const primaryProfile = profiles.find(p => p.id === primaryProfileId);
  
  // Use helper to guarantee valid stack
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

export {
  resolveProfileStack as default
};
