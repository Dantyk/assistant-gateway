// src/core/router/domain-router.mjs
// DEPRECATED: Backward compatibility shim for domain-based routing
// New code should use planner.mjs and profile-resolver.mjs instead

import { resolveProfileStack, loadLastProfile, saveLastProfile } from './profile-resolver.mjs';

let _deprecationWarned = false;

function warnDeprecation() {
  if (!_deprecationWarned) {
    console.warn('\x1b[33m[DEPRECATED]\x1b[0m domain-router.mjs is deprecated. Migrate to capability-based routing with profiles.');
    console.warn('  → See docs/PROFILES.md for migration guide');
    _deprecationWarned = true;
  }
}

/**
 * DEPRECATED: AI-first domain picker
 * Now delegates to profile-resolver and maps profiles back to domains for compatibility
 * 
 * @param {string} input - User input text
 * @param {Object} cfg - Config object
 * @param {string} actor - User ID
 * @param {Object} notesPlugin - Notes plugin instance
 * @returns {Promise<string[]|null>} Array with domain name or null
 */
export async function pickDomains(input, cfg, actor = null, notesPlugin = null) {
  warnDeprecation();
  
  try {
    // Try to load last profile (migrates from old last_domain key if present)
    const lastProfile = await loadLastProfile(actor, { operations: notesPlugin?.operations }, cfg);
    
    // Use profile-resolver to get profile stack
    const profileStack = await resolveProfileStack({
      text: input,
      user: actor,
      context: { cfg, notesPlugin: { operations: notesPlugin?.operations } }
    });
    
    const primaryProfile = profileStack?.primary;
    if (!primaryProfile) {
      return null; // Let AI decide
    }
    
    // Map profile ID back to domain name for backward compatibility
    const domainName = mapProfileToDomain(primaryProfile.id, cfg);
    
    return domainName ? [domainName] : null;
    
  } catch (error) {
    console.error('[domain-router] Error in compatibility shim:', error);
    return null; // Fallback to AI decision
  }
}

/**
 * DEPRECATED: Save domain choice
 * Now saves as profile instead
 */
export async function saveDomainChoice(actor, domain, cfg, notesPlugin) {
  warnDeprecation();
  
  // Map domain to profile
  const profileId = mapDomainToProfile(domain, cfg);
  
  if (profileId && notesPlugin?.operations) {
    await saveLastProfile(actor, profileId, { operations: notesPlugin.operations });
  }
}

/**
 * Map old domain name to new profile ID
 */
function mapDomainToProfile(domainName, cfg) {
  if (!domainName) return null;
  
  // Check legacy mapping in config
  const mapping = cfg._legacy?.domains_to_profiles || {
    'my-smarthome': 'smarthome',
    'my-intranet': 'intranet',
    'general': 'global'
  };
  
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
  
  return fuzzyMatch?.id || 'global';
}

/**
 * Map profile ID back to domain name (reverse mapping)
 */
function mapProfileToDomain(profileId, cfg) {
  if (!profileId) return null;
  
  // Check reverse legacy mapping
  const mapping = cfg._legacy?.profiles_to_domains || {
    'smarthome': 'my-smarthome',
    'intranet': 'my-intranet',
    'global': 'general'
  };
  
  if (mapping[profileId]) {
    return mapping[profileId];
  }
  
  // Try to find domain with same name
  const domains = cfg.domains || [];
  const match = domains.find(d => 
    d.name === profileId ||
    d.name?.toLowerCase().includes(profileId.toLowerCase())
  );
  
  return match?.name || null;
}
