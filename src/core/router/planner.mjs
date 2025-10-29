// src/core/router/planner.mjs
// Capability-based routing planner: Intent → Capability → ACL → Profile Stack → Scoring → Selection

import { embeddingService } from '../embedding/embedding-service.mjs';
import { redactUserInput } from '../telemetry/redact.mjs';
import { logger } from '../telemetry/logger.mjs';
import { metrics } from '../telemetry/metrics.mjs';
import { classifyIntent } from './llm-intent.mjs';
import { buildCapabilityCatalogue } from '../capabilities/registry.mjs';

/**
 * Check if a capability matches safe capability patterns
 * Supports wildcards like "notes.*", "*.get", "*.list"
 * 
 * @param {string} capabilityId - Capability ID to check
 * @param {Array<string>} safePatterns - Safe capability patterns from config
 * @returns {boolean} - True if capability matches any safe pattern
 */
function isSafeCapability(capabilityId, safePatterns = []) {
  if (!capabilityId || !Array.isArray(safePatterns)) return false;
  
  return safePatterns.some(pattern => {
    if (pattern === capabilityId) {
      // Exact match
      return true;
    }
    
    if (pattern.includes('*')) {
      // Wildcard pattern matching
      const regexPattern = pattern
        .replace(/\./g, '\\.')  // Escape dots
        .replace(/\*/g, '.*');   // Convert * to .*
      const regex = new RegExp(`^${regexPattern}$`);
      return regex.test(capabilityId);
    }
    
    return false;
  });
}

/**
 * Detect adapter hint from user input
 * Checks if user mentioned adapter ID or any of its aliases
 * 
 * @param {string} textLower - Lowercase user input
 * @param {Array} candidates - Candidate adapters
 * @param {Object} cfg - Configuration
 * @returns {string|null} - Adapter ID if hint detected, null otherwise
 */
function detectAdapterHintFromInput(textLower, candidates, cfg) {
  const adapters = cfg.adapters || [];
  const candidateAdapterIds = new Set(candidates.map(c => c.adapterId));
  
  for (const adapter of adapters) {
    // Skip if not in candidates
    if (!candidateAdapterIds.has(adapter.id)) continue;
    
    // Check adapter ID
    if (textLower.includes(adapter.id.toLowerCase())) {
      return adapter.id;
    }
    
    // Check aliases
    const aliases = adapter.aliases || [];
    for (const alias of aliases) {
      if (textLower.includes(alias.toLowerCase())) {
        return adapter.id;
      }
    }
  }
  
  return null;
}

/**
 * Get friendly label for adapter (fallback to ID if no label configured)
 * @param {string} adapterId - Adapter ID
 * @param {Object} cfg - Configuration object
 * @returns {string} - Friendly label or adapter ID
 */
function getAdapterLabel(adapterId, cfg) {
  const adapter = (cfg.adapters || []).find(a => a.id === adapterId);
  return adapter?.label || adapterId;
}

/**
 * @typedef {Object} PlanResult
 * @property {"no_capability"|"forbidden"|"execute"|"disambiguate"} action
 * @property {string} [capabilityId] - Matched capability ID
 * @property {string} [selectedAdapterId] - Selected adapter ID
 * @property {string} [plugin] - Plugin type (e.g., "openhab", "openwrt", "notes")
 * @property {string} [operation] - Operation to execute
 * @property {Object} [args] - Operation arguments
 * @property {number} [confidence] - Confidence score (0-1)
 * @property {Array} [candidates] - All scored candidates
 * @property {string} [reason] - Human-readable reason/message
 */

/**
 * Main planning function: LLM Intent → ACL → Scoring → Selection
 * @param {Object} params
 * @param {string} params.text - User input text
 * @param {string} [params.intent] - Pre-detected intent (optional)
 * @param {string} params.user - User ID/actor
 * @param {Object} params.context - Context object { cfg, notesPlugin, role, ... }
 * @returns {Promise<PlanResult>}
 */
async function plan({ text, intent, user, context }) {
  const cfg = context.cfg || {};
  const role = context.role || 'guest';
  const startTime = Date.now();
  
  // Step 1: Resolve overlay stack (contextual layers)
  const { resolveOverlayStack } = await import('./profile-resolver.mjs');
  const overlays = await resolveOverlayStack(user, text, cfg, context.notesPlugin);
  
  // Step 2: Resolve profile stack (needed for LLM catalogue filtering)
  let profileStack = await resolveProfileStack({ text, user, context });
  
  // Guarantee valid profileStack with global fallback
  if (!profileStack || !profileStack.primary || !profileStack.global) {
    const profiles = cfg.profiles || [];
    const globalProfile = profiles.find(p => p.id === 'global') || {
      id: 'global',
      prefer_tags: ['global'],
      prompt_fragments: []
    };
    profileStack = {
      primary: globalProfile,
      global: globalProfile
    };
    logger.warn('Profile stack was falsy, rebuilt with global fallback', { user, text: text.substring(0, 50) });
  }
  
  // Add overlays to profile stack
  profileStack.overlays = overlays;

  // Step 2: LLM Intent Classification (if enabled)
  const llmConfig = cfg.planner?.llm || {};
  const llmEnabled = llmConfig.enabled !== false;
  let llmResult = null;
  let llmUsedInDecision = false;
  
  if (llmEnabled) {
    // Build capability registry for LLM (this would normally come from adapters)
    // For now, we'll build it from adapters in config
    const registry = await buildRegistryFromAdapters(cfg);
    
    // Filter registry for LLM using buildCapabilityCatalogue
    const { capabilities } = buildCapabilityCatalogue({ 
      registry, 
      profileStack, 
      role, 
      cfg 
    });
    
    llmResult = await classifyIntent({
      input: text,
      actor: user,
      role,
      profileStack,
      registry: capabilities,
      cfg
    });
    
    // Handle smalltalk
    if (llmResult.smalltalk?.type) {
      const smalltalkMessages = {
        greet: 'Ahoj! Ako ti môžem pomôcť? Napr.: „zoznam poznámok", „zapni svetlo v obývačke", „zmeň heslo na Wi-Fi"',
        thanks: 'Niet za čo! Rád som pomohol.',
        goodbye: 'Dovidenia! Maj sa pekne.'
      };
      
      const result = {
        action: 'answer',
        message: smalltalkMessages[llmResult.smalltalk.type] || 'Ahoj!',
        smalltalk: llmResult.smalltalk
      };
      
      logPlannerDecision({ 
        actor: user, 
        role, 
        result, 
        profileStack,
        duration: Date.now() - startTime, 
        cfg, 
        userInput: text,
        llmIntents: [],
        usedInDecision: false
      });
      
      return result;
    }
    
    // Handle clarify from LLM
    if (llmResult.clarify) {
      const result = {
        action: 'clarify',
        message: llmResult.clarify.question,
        suggestions: llmResult.clarify.options?.map(opt => ({ text: opt })) || []
      };
      
      logPlannerDecision({ 
        actor: user, 
        role, 
        result, 
        profileStack,
        duration: Date.now() - startTime, 
        cfg, 
        userInput: text,
        llmIntents: [],
        usedInDecision: false
      });
      
      return result;
    }
  }

  // Step 3: Build candidates from LLM intents OR fallback to keyword detection
  let candidates = [];
  
  if (llmEnabled && llmResult && llmResult.intents.length > 0) {
    // Use LLM intents (with profile tag preference and adapter fallback)
    const minConfidence = llmConfig.min_llm_confidence || 0.30;
    const filteredIntents = llmResult.intents.filter(i => i.confidence >= minConfidence);
    
    // Build registry for effective capability lookup
    const registry = await buildRegistryFromAdapters(cfg);
    
    // Build candidates using effective registry (respects inherit + disables)
    candidates = await buildCandidatesFromLLMIntents(filteredIntents, profileStack, cfg, registry);
    
    // Apply ACL filter to LLM-derived candidates
    candidates = await filterCandidatesByACL(candidates, user, role, cfg, context);
    
    // Mark LLM as used if we have candidates after ACL
    llmUsedInDecision = candidates.length > 0;
    
    // Track LLM usage in telemetry
    metrics.plannerLlmUsed.inc({ used: llmUsedInDecision.toString() });
  }
  
  // Fallback to keyword detection if LLM found nothing
  if (candidates.length === 0) {
    const capability = await detectCapability(text, intent, cfg);
    if (!capability) {
      const result = {
        action: 'clarify',
        message: 'S čím chceš pomôcť? Napr.: „zoznam poznámok", „zapni svetlo v obývačke", „zmeň heslo na Wi-Fi"',
        suggestions: [
          { text: 'zoznam poznámok', capabilityId: 'notes.list' },
          { text: 'aká je teplota v obývačke', capabilityId: 'climate.get' },
          { text: 'zmeň heslo na Wi-Fi', capabilityId: 'wifi.set' }
        ]
      };
      logPlannerDecision({ 
        actor: user, 
        role, 
        result, 
        profileStack,
        duration: Date.now() - startTime, 
        cfg, 
        userInput: text,
        llmIntents: llmResult?.intents.map(i => ({ capabilityId: i.capabilityId, confidence: i.confidence })) || [],
        usedInDecision: false
      });
      return result;
    }
    
    candidates = await findCandidateAdapters(capability, profileStack, cfg);
    
    if (candidates.length === 0) {
      const result = {
        action: 'clarify',
        capabilityId: capability.id,
        message: `Nemám prístup k funkcii "${capability.id}". Skús to inak.`,
        suggestions: [
          { text: 'zoznam poznámok', capabilityId: 'notes.list' },
          { text: 'zapni svetlo v obývačke', capabilityId: 'lights.set' }
        ]
      };
      logPlannerDecision({ 
        actor: user, 
        role, 
        capabilityId: capability.id, 
        result, 
        candidates: [], 
        profileStack,
        duration: Date.now() - startTime, 
        cfg, 
        userInput: text,
        llmIntents: llmResult?.intents.map(i => ({ capabilityId: i.capabilityId, confidence: i.confidence })) || [],
        usedInDecision: llmUsedInDecision
      });
      return result;
    }
    
    // Add capability info to candidates
    candidates = candidates.map(c => ({ ...c, capability }));
  }

  // Step 4: ACL filtering
  const allowedCandidates = await filterCandidatesByACL(candidates, user, role, cfg, context);
  
  if (allowedCandidates.length === 0) {
    const capId = candidates[0]?.capability?.id || candidates[0]?.capabilityId;
    const result = {
      action: 'forbidden',
      capabilityId: capId,
      reason: `Nemáte oprávnenie na túto akciu (${capId}).`
    };
    logPlannerDecision({ 
      actor: user, 
      role, 
      capabilityId: capId, 
      result, 
      candidates: candidates.map(c => ({ adapterId: c.adapterId, blocked: true })),
      profileStack,
      duration: Date.now() - startTime, 
      cfg,
      userInput: text,
      llmIntents: llmResult?.intents.map(i => ({ capabilityId: i.capabilityId, confidence: i.confidence })) || [],
      usedInDecision: llmUsedInDecision
    });
    return result;
  }

  // Step 4.5: Profile Inference - check if primary profile is unclear and infer from candidates
  const { resolveActiveProfile, inferProfileFromCandidates, getLastProfileId } = await import('./profile-resolver.mjs');
  
  // Get profile resolution metadata
  const { profile: currentProfile, source: profileSource, confidence: profileConfidence } = 
    await resolveActiveProfile({ text, user, context });
  
  // Determine if primary profile is unclear
  const primaryIsUnclear = !currentProfile
    || currentProfile.id === 'global'
    || ['last', 'default'].includes(profileSource)
    || (typeof profileConfidence === 'number' && profileConfidence < 0.5);
  
  let profileInferred = false;
  let originalProfileStack = profileStack;
  
  if (primaryIsUnclear && allowedCandidates.length > 0) {
    console.log(`[planner] Primary profile unclear (source=${profileSource}, confidence=${profileConfidence}), inferring from ${allowedCandidates.length} candidates`);
    
    // Fetch last profile ID for tie-breaking
    const lastProfileId = await getLastProfileId(user, context.notesPlugin);
    
    // Infer profile from candidates
    const inferredProfile = inferProfileFromCandidates(allowedCandidates, cfg, user, lastProfileId);
    
    if (inferredProfile) {
      console.log(`[planner] Inferred primary profile: "${inferredProfile.id}" (was: "${currentProfile?.id || 'none'}")`);
      
      // Rebuild profileStack with inferred primary
      const profiles = cfg.profiles || [];
      const globalProfile = profiles.find(p => p.id === 'global') || {
        id: 'global',
        prefer_tags: ['global'],
        prompt_fragments: []
      };
      
      profileStack = {
        primary: inferredProfile,
        global: globalProfile
      };
      
      profileInferred = true;
    } else {
      console.log(`[planner] Could not infer profile from candidates, using original: "${currentProfile?.id || 'none'}"`);
    }
  }

  // Step 4.6: Detect adapter hints from user input
  const textLower = text.toLowerCase();
  const hintedAdapter = detectAdapterHintFromInput(textLower, allowedCandidates, cfg);
  
  // If user explicitly mentioned an adapter and there's exactly one match, select it directly
  if (hintedAdapter && allowedCandidates.filter(c => c.adapterId === hintedAdapter).length === 1) {
    const hintedCandidate = allowedCandidates.find(c => c.adapterId === hintedAdapter);
    const capId = hintedCandidate.capability?.id || hintedCandidate.capabilityId;
    
    logger.info('Adapter hint detected from input', { 
      adapterId: hintedAdapter, 
      userInput: text.substring(0, 50) 
    });
    
    const result = {
      action: 'execute',
      capabilityId: capId,
      selectedAdapterId: hintedCandidate.adapterId,
      selectedCandidate: hintedCandidate,
      plugin: hintedCandidate.pluginType,
      operation: hintedCandidate.capability?.operation,
      args: hintedCandidate.args || {},
      confidence: 1.0,  // High confidence due to explicit mention
      adapterHint: true,
      candidates: [hintedCandidate]
    };
    
    logPlannerDecision({ 
      actor: user, 
      role, 
      capabilityId: capId, 
      result, 
      candidates: [{ adapterId: hintedCandidate.adapterId, score: 1.0, adapterHint: true }],
      profileStack,
      duration: Date.now() - startTime,
      cfg,
      userInput: text,
      llmIntents: llmResult?.intents.map(i => ({ capabilityId: i.capabilityId, confidence: i.confidence })) || [],
      usedInDecision: llmUsedInDecision
    });
    
    return result;
  }

  // Step 5: Scoring & ranking (with adapter hint boost if detected)
  const scoredCandidates = await scoreCandidatesWithLLM(
    allowedCandidates, 
    text, 
    profileStack, 
    cfg, 
    llmResult,
    hintedAdapter  // Pass hint to scoring function
  );

  if (scoredCandidates.length === 0) {
    const result = {
      action: 'clarify',
      message: 'S čím chceš pomôcť? Napr.: „zoznam poznámok", „zapni svetlo v obývačke", „zmeň heslo na Wi-Fi"',
      suggestions: [
        { text: 'zoznam poznámok', capabilityId: 'notes.list' },
        { text: 'aká je teplota v obývačke', capabilityId: 'climate.get' },
        { text: 'zmeň heslo na Wi-Fi', capabilityId: 'wifi.set' }
      ]
    };
    logPlannerDecision({ 
      actor: user, 
      role, 
      result, 
      candidates: [],
      profileStack,
      duration: Date.now() - startTime,
      cfg,
      userInput: text,
      llmIntents: llmResult?.intents.map(i => ({ capabilityId: i.capabilityId, confidence: i.confidence })) || [],
      usedInDecision: llmUsedInDecision
    });
    return result;
  }

  // Step 6: Selection logic
  const capId = scoredCandidates[0]?.capability?.id || scoredCandidates[0]?.capabilityId;
  const result = selectAdapter(scoredCandidates, { id: capId }, cfg);
  result.profileStack = profileStack;
  
  // Telemetry: log decision with full context
  logPlannerDecision({ 
    actor: user, 
    role, 
    capabilityId: capId, 
    result, 
    candidates: scoredCandidates.map(c => ({ adapterId: c.adapterId, score: c.confidence })),
    profileStack,
    profileSource,
    profileInferred,
    duration: Date.now() - startTime,
    cfg,
    userInput: text,
    llmIntents: llmResult?.intents.map(i => ({ capabilityId: i.capabilityId, confidence: i.confidence })) || [],
    usedInDecision: llmUsedInDecision
  });
  
  return result;
}

/**
 * Detect capability from user input
 * Simple keyword-based mapping for now; can be extended with ML
 */
async function detectCapability(text, intent, cfg) {
  const t = text.toLowerCase();
  
  // Simple keyword mapping (can be extended to use intent classifier)
  // Priority: specific keywords → general patterns
  
  // Smart home - lights
  if (/\b(zapni|vypni|stlm|rozsvieť|zhasni)\b.*\b(svetlo|svetlá|žiarovk|lamp|light)/i.test(t)) {
    return { id: 'lights.set', category: 'smarthome' };
  }
  if (/\b(aká|ako|status|stav|check)\b.*\b(svetlo|svetlá|žiarovk|lamp|light)/i.test(t)) {
    return { id: 'lights.get', category: 'smarthome' };
  }
  
  // Smart home - climate
  if (/\b(nastav|zmeň|set)\b.*\b(teplot|temperature|termostat|klíma)/i.test(t)) {
    return { id: 'climate.set', category: 'smarthome' };
  }
  if (/\b(aká|ako|koľko|what|check)\b.*\b(teplot|temperature|teplo|chlad)/i.test(t)) {
    return { id: 'climate.get', category: 'smarthome' };
  }
  
  // Smart home - blinds
  if (/\b(zdvihni|spusť|otvor|zatvor|open|close|up|down)\b.*\b(rolet|žalúzi|blind|shutter)/i.test(t)) {
    return { id: 'blinds.set', category: 'smarthome' };
  }
  if (/\b(aká|ako|stav|pozícia|position)\b.*\b(rolet|žalúzi|blind|shutter)/i.test(t)) {
    return { id: 'blinds.get', category: 'smarthome' };
  }
  
  // Smart home - scenes
  if (/\b(aktivuj|zapni|spusti|activate|run)\b.*\b(scén|scene)/i.test(t)) {
    return { id: 'scenes.set', category: 'smarthome' };
  }
  if (/\b(aká|ako|ktorá|status)\b.*\b(scén|scene)/i.test(t)) {
    return { id: 'scenes.get', category: 'smarthome' };
  }
  
  // Network - WiFi
  if (/\b(zmeň|nastav|change|set)\b.*\b(wifi|ssid|heslo|password)/i.test(t)) {
    return { id: 'wifi.set', category: 'network' };
  }
  if (/\b(aké|what|show|zobraz)\b.*\b(wifi|ssid|heslo|password)/i.test(t)) {
    return { id: 'wifi.get', category: 'network' };
  }
  
  // Network - device blocking
  if (/\b(zablokuj|odblokuj|block|unblock)\b/i.test(t)) {
    return { id: 'device.block', category: 'network' };
  }
  
  // Network - devices list
  if (/\b(zariadeni|device|klient|client|pripojený|connected)\b.*\b(zoznam|list|všetk)/i.test(t)) {
    return { id: 'devices.list', category: 'network' };
  }
  
  // Network - DHCP
  if (/\b(dhcp|ip\s+adres|lease)/i.test(t)) {
    return { id: 'dhcp.get', category: 'network' };
  }
  
  // Network - firewall
  if (/\b(firewall|pravidl|rule|port.*forward)/i.test(t)) {
    return { id: 'firewall.get', category: 'network' };
  }
  
  // Notes - save/set
  if (/\b(ulož|zapamätaj|save|remember|zaznamenaj)\b/i.test(t)) {
    return { id: 'note.set', category: 'notes' };
  }
  
  // Notes - get
  if (/\b(načítaj|zobraz|show|get|aká.*poznámk)\b.*\b(poznámk|note)/i.test(t)) {
    return { id: 'note.get', category: 'notes' };
  }
  
  // Notes - list
  if (/\b(zoznam|list|všetk).*\b(poznám|note)/i.test(t)) {
    return { id: 'notes.list', category: 'notes' };
  }
  
  // Notes - search
  if (/\b(hľadaj|search|nájdi|find)\b.*\b(poznámk|note)/i.test(t)) {
    // Semantic search if asking about content
    if (/\b(o\s+\w+|about|týkajúc)/i.test(t)) {
      return { id: 'notes.semantic_search', category: 'notes' };
    }
    return { id: 'notes.search', category: 'notes' };
  }
  
  // Notes - delete
  if (/\b(vymaž|zmaž|delete|odstráň|remove)\b.*\b(poznámk|note)/i.test(t)) {
    return { id: 'note.delete', category: 'notes' };
  }
  
  // Default: if contains "poznámk" or "note" → assume notes.list as fallback
  if (/\b(poznámk|note)/i.test(t)) {
    return { id: 'notes.list', category: 'notes' };
  }
  
  return null;
}

/**
 * Resolve profile stack (primary + global fallback)
 * Delegates to profile-resolver module
 */
async function resolveProfileStack({ text, user, context }) {
  // Import profile-resolver dynamically to avoid circular deps
  const { resolveProfileStack: resolve } = await import('./profile-resolver.mjs');
  return await resolve({ text, user, context });
}

/**
 * Find all adapters that provide the given capability
 */
async function findCandidateAdapters(capability, profileStack, cfg) {
  const candidates = [];
  const adapters = cfg.adapters || cfg.instances || []; // backward compat
  
  for (const adapter of adapters) {
    // Get adapter capabilities (delegate to plugin)
    const adapterCaps = await getAdapterCapabilities(adapter, cfg);
    
    // Check if adapter provides this capability
    const matchingCap = adapterCaps.find(c => c.id === capability.id);
    if (!matchingCap) continue;
    
    // Check if adapter matches profile tags
    const tags = adapter.tags || [];
    const profileTags = [
      ...(profileStack.primary?.prefer_tags || []),
      ...(profileStack.global?.prefer_tags || [])
    ];
    
    candidates.push({
      adapterId: adapter.id,
      pluginType: adapter.type,
      capability: matchingCap,
      tags,
      profileTags,
      config: adapter
    });
  }
  
  return candidates;
}

/**
 * Get effective capabilities for an adapter (via plugin BASE_CAPABILITIES)
 */
async function getAdapterCapabilities(adapter, cfg) {
  try {
    // Dynamically load plugin adapter to get BASE_CAPABILITIES
    const pluginPath = `../../plugins/${adapter.type}/${adapter.type}-adapter.mjs`;
    const plugin = await import(pluginPath);
    
    if (typeof plugin.getCapabilities === 'function') {
      return plugin.getCapabilities(adapter);
    } else if (Array.isArray(plugin.BASE_CAPABILITIES)) {
      // Fallback: apply disables/extras manually
      let caps = [...plugin.BASE_CAPABILITIES];
      const disables = new Set(adapter.capabilities?.disables || []);
      caps = caps.filter(c => !disables.has(c.id));
      
      if (adapter.capabilities?.extras) {
        caps = caps.concat(adapter.capabilities.extras);
      }
      
      return caps;
    }
  } catch (error) {
    console.warn(`[planner] Failed to load capabilities for ${adapter.id}:`, error.message);
  }
  
  return [];
}

/**
 * Build capability registry from adapter configs
 * This creates a simplified registry for LLM classification
 * Supports dynamic plugin imports, capability inheritance, and safe merging
 */
async function buildRegistryFromAdapters(cfg) {
  const adapters = cfg.adapters || [];
  const registry = [];
  
  for (const adapter of adapters) {
    try {
      const adapterId = adapter.id;
      const adapterType = adapter.plugin || adapter.type;
      
      if (!adapterId || !adapterType) {
        logger.warn('Skipping adapter without id or type', { adapter });
        continue;
      }
      
      // Dynamically import the plugin adapter module
      let plugin = null;
      let baseCaps = [];
      
      try {
        const pluginPath = `../../plugins/${adapterType}/${adapterType}-adapter.mjs`;
        plugin = await import(pluginPath);
        
        // Get base capabilities from plugin
        if (typeof plugin.getCapabilities === 'function') {
          baseCaps = plugin.getCapabilities(adapter);
        } else if (Array.isArray(plugin.BASE_CAPABILITIES)) {
          baseCaps = plugin.BASE_CAPABILITIES;
        }
      } catch (importError) {
        logger.debug('Could not import plugin for capabilities', { 
          adapterId, 
          adapterType, 
          error: importError.message 
        });
        // Continue with empty baseCaps
      }
      
      // Normalize adapter capabilities config (object or undefined)
      const capCfg = adapter.capabilities ?? { inherit: true, disables: [], extras: [] };
      
      // Handle both object and array formats
      let disables = [];
      let extras = [];
      let inherit = true;
      
      if (Array.isArray(capCfg)) {
        // Legacy array format: treat as extras with full inheritance
        extras = capCfg;
        inherit = true;
      } else if (typeof capCfg === 'object' && capCfg !== null) {
        // Object format with inherit/disables/extras
        disables = Array.isArray(capCfg.disables) ? capCfg.disables : [];
        extras = Array.isArray(capCfg.extras) ? capCfg.extras : [];
        inherit = capCfg.inherit !== false;
      }
      
      // Build effective capabilities list
      let effective = inherit ? [...(Array.isArray(baseCaps) ? baseCaps : [])] : [];
      if (extras.length) {
        effective.push(...extras);
      }
      if (disables.length) {
        effective = effective.filter(c => c && c.id && !disables.includes(c.id));
      }
      
      // Defensive checks
      if (!Array.isArray(effective)) {
        effective = [];
      }
      effective = effective.filter(c => c && typeof c.id === 'string');
      
      // Register capabilities
      for (const cap of effective) {
        // Require operation or skip with warning
        if (!cap.operation) {
          logger.warn('Skipping capability without operation', { 
            adapterId, 
            capabilityId: cap.id 
          });
          continue;
        }
        
        registry.push({
          capabilityId: cap.id,
          description: cap.description || cap.id,
          examples: cap.examples || [],
          adapterIds: [adapterId],
          tags: cap.tags || [],
          plugin: adapterType,
          operation: cap.operation
        });
      }
      
    } catch (error) {
      // Log warning but continue processing other adapters
      logger.warn('Error building registry for adapter', { 
        adapterId: adapter?.id, 
        error: error.message 
      });
    }
  }
  
  return registry;
}

/**
 * Build candidates from LLM intents
 * Maps LLM capability IDs to actual adapter candidates
 */
/**
 * Build candidates from LLM intents
 * Maps LLM capability IDs to actual adapter candidates using the effective registry
 * Tries profile tag matches first, then falls back to all adapters
 * 
 * @param {Array} llmIntents - LLM classified intents
 * @param {Object} profileStack - Profile stack {primary, global}
 * @param {Object} cfg - Configuration
 * @param {Array} registry - Effective capability registry (respects inherit + disables)
 * @returns {Promise<Array>} - Candidate objects
 */
async function buildCandidatesFromLLMIntents(llmIntents, profileStack, cfg, registry) {
  const candidates = [];
  const adapters = cfg.adapters || [];
  
  for (const intent of llmIntents) {
    const { capabilityId, confidence, adapterHints, args } = intent;
    
    // Find all registry items matching this capability
    const items = registry.filter(r => r.capabilityId === capabilityId);
    
    if (items.length === 0) {
      logger.warn('Capability not found in registry', { capabilityId });
      continue;
    }
    
    // Extract unique adapter IDs from registry items
    const adapterIds = Array.from(new Set(items.flatMap(i => i.adapterIds || [])));
    
    // Map IDs to adapter objects from cfg.adapters
    const allMatching = adapters.filter(a => adapterIds.includes(a.id));
    
    if (allMatching.length === 0) {
      logger.warn('No adapters found for capability', { capabilityId, adapterIds });
      continue;
    }
    
    // 1) Try to match adapters by profile tags first
    const profileTags = new Set([
      ...(profileStack?.primary?.prefer_tags || []),
      ...(profileStack?.global?.prefer_tags || [])
    ]);
    
    let selectedAdapters = [];
    
    if (profileTags.size > 0) {
      selectedAdapters = allMatching.filter(adapter => {
        const adapterTags = adapter.tags || [];
        return adapterTags.some(tag => profileTags.has(tag));
      });
    }
    
    // 2) Fallback to all matching adapters if no tag matches
    if (selectedAdapters.length === 0) {
      selectedAdapters = allMatching;
    }
    
    // 3) Apply adapter hints if provided (override profile tags)
    if (adapterHints && adapterHints.length > 0) {
      const hinted = allMatching.filter(a => adapterHints.includes(a.id));
      if (hinted.length > 0) {
        selectedAdapters = hinted;
      }
    }
    
    // Create candidates with capability info from registry
    for (const adapter of selectedAdapters) {
      // Find the registry item for this adapter
      const item = items.find(i => (i.adapterIds || []).includes(adapter.id)) || items[0];
      
      candidates.push({
        adapterId: adapter.id,
        pluginType: item.plugin,
        capabilityId,
        capability: {
          id: capabilityId,
          category: capabilityId.split('.')[0],
          description: item.description || capabilityId,
          operation: item.operation,
          tags: item.tags || []
        },
        tags: adapter.tags || [],
        args: args || {},
        confidence: confidence,  // LLM confidence as starting point
        scores: {
          llm: confidence,
          semantic: 0,
          keyword: 0,
          tags: 0
        },
        profileStack,
        fromLLM: true  // Mark as LLM-originated candidate
      });
    }
  }
  
  return candidates;
}

/**
 * Filter candidates by ACL (unified function for both LLM and keyword candidates)
 */
async function filterCandidatesByACL(candidates, user, role, cfg, context) {
  const { isCapabilityAllowed, resolveRole } = await import('../../router/rbac.mjs').catch(() => ({
    isCapabilityAllowed: () => true,
    resolveRole: () => 'guest'
  }));
  
  const actualRole = role || context?.role || resolveRole(context);
  
  return candidates.filter(candidate => {
    const capId = candidate.capabilityId || candidate.capability?.id;
    return isCapabilityAllowed({ user, role: actualRole, capabilityId: capId, cfg });
  });
}

/**
 * Score candidates with LLM confidence integration
 * New scoring formula: LLM confidence (0.60) + semantic (0.20) + keyword (0.10) + tags (0.10)
 * 
 * @param {Array} candidates - Candidates to score
 * @param {string} text - User input
 * @param {Object} profileStack - Profile stack
 * @param {Object} cfg - Configuration
 * @param {Object} llmResult - LLM classification result
 * @param {string|null} hintedAdapter - Adapter ID if hint detected from input
 * @returns {Promise<Array>} - Scored and sorted candidates
 */
async function scoreCandidatesWithLLM(candidates, text, profileStack, cfg, llmResult, hintedAdapter = null) {
  const scored = [];
  const llmConfig = cfg.planner?.llm || {};
  const highConfidenceThreshold = llmConfig.high_confidence_threshold || 0.70;
  const minLlmConfidence = llmConfig.min_llm_confidence || 0.30;
  const safeCapabilities = llmConfig.safe_capabilities || [];
  
  for (const candidate of candidates) {
    let llmScore = 0;
    let semanticScore = 0;
    let keywordScore = 0;
    let tagScore = 0;
    
    // 1. LLM confidence (check both locations for backward compatibility)
    if (candidate.scores?.llm !== undefined) {
      llmScore = candidate.scores.llm;
    } else if (candidate.llmConfidence !== undefined) {
      llmScore = candidate.llmConfidence;
    }
    
    const capId = candidate.capabilityId || candidate.capability?.id || '';
    const isSafe = isSafeCapability(capId, safeCapabilities);
    
    // Adapter hint boost: if this candidate matches the hinted adapter, boost tags score
    const hasAdapterHint = hintedAdapter && candidate.adapterId === hintedAdapter;
    
    // For safe capabilities with high LLM confidence, we can skip other checks
    if (isSafe && llmScore >= minLlmConfidence) {
      // Trust LLM completely for safe read operations
      // Use LLM confidence directly as final score, plus adapter hint boost
      const finalScore = hasAdapterHint ? Math.min(llmScore + 0.2, 1.0) : llmScore;
      
      scored.push({
        ...candidate,
        confidence: finalScore,
        scores: {
          llm: llmScore,
          semantic: 0,
          keyword: 0,
          tags: hasAdapterHint ? 0.2 : 0
        },
        highConfidenceLLM: llmScore >= highConfidenceThreshold,
        safeCapability: true,
        adapterHint: hasAdapterHint
      });
      continue; // Skip other scoring for safe capabilities
    }
    
    // 2. Semantic similarity (lightweight check)
    try {
      const examples = candidate.capability?.examples || [];
      if (examples.length > 0) {
        const textLower = text.toLowerCase();
        const exampleMatch = examples.some(ex => textLower.includes(ex.toLowerCase()));
        semanticScore = exampleMatch ? 0.8 : 0.2;
      }
    } catch (error) {
      semanticScore = 0;
    }
    
    // 3. Keyword matching (simple)
    const textLower = text.toLowerCase();
    const capParts = capId.split('.');
    keywordScore = capParts.some(part => textLower.includes(part)) ? 0.7 : 0.1;
    
    // 4. Tag affinity (with adapter hint boost)
    const candidateTags = candidate.capability?.tags || [];
    const profileTags = [
      ...(profileStack?.primary?.prefer_tags || []),
      ...(profileStack?.global?.prefer_tags || [])
    ];
    const tagMatches = candidateTags.filter(t => profileTags.includes(t)).length;
    tagScore = tagMatches > 0 ? Math.min(tagMatches * 0.3, 1.0) : 0;
    
    // Add strong boost if adapter was hinted in user input
    const adapterHintBoost = hasAdapterHint ? 0.3 : 0;
    tagScore = Math.min(tagScore + adapterHintBoost, 1.0);
    
    // Final score calculation with high-confidence LLM boost
    let finalScore;
    
    if (llmScore >= highConfidenceThreshold) {
      // High-confidence LLM: trust it strongly, allow weak keywords
      // Give LLM even more weight (80%) when it's highly confident
      finalScore = (
        llmScore * 0.80 +
        semanticScore * 0.10 +
        keywordScore * 0.05 +
        tagScore * 0.05
      );
    } else {
      // Normal LLM-first weighting
      finalScore = (
        llmScore * 0.60 +
        semanticScore * 0.20 +
        keywordScore * 0.10 +
        tagScore * 0.10
      );
    }
    
    // Apply additional boost for adapter hint (outside weighted formula)
    if (hasAdapterHint) {
      finalScore = Math.min(finalScore + 0.15, 1.0);
    }
    
    scored.push({
      ...candidate,
      confidence: finalScore,
      scores: {
        llm: llmScore,
        semantic: semanticScore,
        keyword: keywordScore,
        tags: tagScore
      },
      highConfidenceLLM: llmScore >= highConfidenceThreshold,
      safeCapability: isSafe,
      adapterHint: hasAdapterHint
    });
  }
  
  // Sort by confidence descending
  scored.sort((a, b) => b.confidence - a.confidence);
  
  return scored;
}

/**
 * Filter candidates by ACL (capability-based permissions)
 * Prefers context.role if present; only fallback to resolveRole if missing
 */
async function filterByACL(candidates, user, capability, cfg, context) {
  // Import rbac module
  const { isCapabilityAllowed, resolveRole } = await import('../../router/rbac.mjs').catch(() => ({
    isCapabilityAllowed: () => true, // fallback if not yet implemented
    resolveRole: () => 'guest'
  }));
  
  // Prefer context.role if present; only fallback to resolveRole if missing
  const role = context?.role || resolveRole(context);
  
  const allowed = candidates.filter(candidate => {
    return isCapabilityAllowed({ user, role, capabilityId: capability.id, cfg });
  });
  
  return allowed;
}

/**
 * Score candidates using hybrid approach:
 * - Semantic similarity (if embeddings available)
 * - Keyword matching
 * - Tag affinity
 * - Lexicon matching (for openhab)
 */
async function scoreCandidates(candidates, text, profileStack, cfg) {
  const weights = cfg.planner?.weights || {
    semantic: 0.50,
    keyword: 0.20,
    tags: 0.15,
    lexicon: 0.15
  };
  
  const scored = [];
  
  for (const candidate of candidates) {
    let semanticScore = 0;
    let keywordScore = 0;
    let tagAffinityScore = 0;
    let lexiconScore = 0;
    
    // 1. Semantic similarity (if embeddings available)
    try {
      const examples = candidate.capability.examples || [];
      if (examples.length > 0) {
        const results = await embeddingService.findSimilarCandidates(
          text,
          [{ key: candidate.adapterId, examples }],
          cfg.semantic
        );
        semanticScore = results[0]?.score || 0;
      }
    } catch (error) {
      // Embeddings not available, adjust weights
      weights.semantic = 0;
      weights.keyword = 0.45;
      weights.tags = 0.35;
      weights.lexicon = 0.20;
    }
    
    // 2. Keyword matching
    keywordScore = calculateKeywordMatch(text, candidate.capability.examples || []);
    
    // 3. Tag affinity (overlay-aware layered scoring)
    tagAffinityScore = scoreTagAffinity(candidate.tags, profileStack);
    
    // 4. Overlay boost: if candidate matches any overlay prefer_tags, +0.2 boost
    let overlayBoost = 0;
    const overlays = profileStack.overlays || [];
    for (const overlay of overlays) {
      const overlayTags = overlay.prefer_tags || [];
      if (candidate.tags.some(tag => overlayTags.includes(tag))) {
        overlayBoost = 0.2;
        break;
      }
    }
    
    // 5. Lexicon matching (for openhab - check if text mentions room/device names)
    if (candidate.pluginType === 'openhab') {
      lexiconScore = await calculateLexiconMatch(text, candidate.adapterId, candidate.config);
    }
    
    // Normalize weights if semantic is disabled
    const totalWeight = weights.semantic + weights.keyword + weights.tags + weights.lexicon;
    const normalizedWeights = {
      semantic: weights.semantic / totalWeight,
      keyword: weights.keyword / totalWeight,
      tags: weights.tags / totalWeight,
      lexicon: weights.lexicon / totalWeight
    };
    
    const finalScore = (
      semanticScore * normalizedWeights.semantic +
      keywordScore * normalizedWeights.keyword +
      tagAffinityScore * normalizedWeights.tags +
      lexiconScore * normalizedWeights.lexicon +
      overlayBoost  // Add overlay boost directly
    );
    
    scored.push({
      ...candidate,
      scores: {
        semantic: semanticScore,
        keyword: keywordScore,
        tagAffinity: tagAffinityScore,
        lexicon: lexiconScore,
        overlayBoost: overlayBoost,
        final: finalScore
      },
      confidence: finalScore
    });
  }
  
  // Sort by final score descending
  scored.sort((a, b) => b.confidence - a.confidence);
  
  return scored;
}

/**
 * Calculate keyword match score (simple substring/word matching)
 */
function calculateKeywordMatch(text, examples) {
  if (!examples || examples.length === 0) return 0;
  
  const t = text.toLowerCase();
  const words = t.split(/\s+/);
  
  let matches = 0;
  for (const example of examples) {
    const ex = String(example).toLowerCase();
    const exWords = ex.split(/\s+/);
    
    // Check for word overlap
    for (const word of words) {
      if (word.length > 2 && exWords.some(ew => ew.includes(word) || word.includes(ew))) {
        matches++;
      }
    }
  }
  
  return Math.min(1.0, matches / Math.max(1, words.length));
}

/**
 * Calculate tag affinity with overlay-aware layered scoring
 * Overlays get highest weight (1.0), primary (0.6), global (0.3)
 * 
 * @param {Array<string>} adapterTags - Tags from adapter
 * @param {Object} profileStack - Profile stack with overlays, primary, global
 * @returns {number} - Weighted tag affinity score [0, 1]
 */
function scoreTagAffinity(adapterTags, profileStack) {
  if (!adapterTags || adapterTags.length === 0) return 0;
  
  const overlays = profileStack.overlays || [];
  const primary = profileStack.primary;
  const global = profileStack.global;
  
  // Build layered tag sets with weights
  const layers = [];
  
  // Overlays: weight 1.0 (highest priority)
  for (const overlay of overlays) {
    const tags = overlay.prefer_tags || [];
    if (tags.length > 0) {
      layers.push({ tags, weight: 1.0, name: `overlay:${overlay.id}` });
    }
  }
  
  // Primary: weight 0.6
  if (primary && primary.prefer_tags && primary.prefer_tags.length > 0) {
    layers.push({ tags: primary.prefer_tags, weight: 0.6, name: `primary:${primary.id}` });
  }
  
  // Global: weight 0.3 (lowest priority)
  if (global && global.prefer_tags && global.prefer_tags.length > 0) {
    layers.push({ tags: global.prefer_tags, weight: 0.3, name: `global:${global.id}` });
  }
  
  if (layers.length === 0) return 0.5; // Neutral if no tags
  
  // Calculate weighted Jaccard similarity per layer, take max
  let maxScore = 0;
  
  for (const layer of layers) {
    const intersection = adapterTags.filter(tag => layer.tags.includes(tag));
    if (intersection.length === 0) continue;
    
    const union = [...new Set([...adapterTags, ...layer.tags])];
    const jaccard = intersection.length / union.length;
    const weightedScore = jaccard * layer.weight;
    
    if (weightedScore > maxScore) {
      maxScore = weightedScore;
    }
  }
  
  return maxScore;
}

/**
 * Calculate tag affinity (Jaccard similarity) - legacy for backward compat
 */
function calculateTagAffinity(adapterTags, profileTags) {
  if (!profileTags || profileTags.length === 0) return 0.5; // neutral
  if (!adapterTags || adapterTags.length === 0) return 0;
  
  const intersection = adapterTags.filter(tag => profileTags.includes(tag));
  const union = [...new Set([...adapterTags, ...profileTags])];
  
  return intersection.length / union.length;
}

/**
 * Calculate lexicon match for openhab adapters
 * Check if text mentions room names or device labels from lexicon.yaml
 */
async function calculateLexiconMatch(text, adapterId, adapterConfig) {
  try {
    // Read lexicon.yaml if exists
    const fs = await import('node:fs');
    const path = await import('node:path');
    const yaml = await import('yaml');
    
    const lexiconPath = path.join(adapterConfig.path, 'lexicon.yaml');
    if (!fs.existsSync(lexiconPath)) return 0;
    
    const lexiconContent = await fs.promises.readFile(lexiconPath, 'utf-8');
    const lexicon = yaml.parse(lexiconContent);
    
    const t = text.toLowerCase();
    let mentions = 0;
    let totalItems = 0;
    
    // Check locations
    for (const [locKey, locVal] of Object.entries(lexicon.locations || {})) {
      totalItems++;
      if (t.includes(locKey.toLowerCase()) || t.includes(String(locVal).toLowerCase())) {
        mentions++;
      }
    }
    
    // Check items
    for (const item of lexicon.items || []) {
      totalItems++;
      const label = item.label?.toLowerCase() || '';
      const itemName = item.name?.toLowerCase() || '';
      if (t.includes(label) || t.includes(itemName)) {
        mentions++;
      }
    }
    
    return totalItems > 0 ? mentions / totalItems : 0;
    
  } catch (error) {
    return 0;
  }
}

/**
 * Select adapter based on scored candidates and thresholds
 */
function selectAdapter(scoredCandidates, capability, cfg) {
  const globalThresholds = cfg.planner?.thresholds || {
    auto_execute_min: 0.72,
    delta_min: 0.10
  };
  
  // Merge per-capability overrides if present
  const perCapThresholds = globalThresholds.perCapability?.[capability.id] || {};
  const thresholds = {
    auto_execute_min: perCapThresholds.auto_execute_min ?? globalThresholds.auto_execute_min,
    delta_min: perCapThresholds.delta_min ?? globalThresholds.delta_min
  };
  
  if (scoredCandidates.length === 0) {
    return {
      action: 'no_capability',
      capabilityId: capability.id,
      reason: 'Žiadny adapter neposkytuje túto schopnosť.'
    };
  }
  
  if (scoredCandidates.length === 1) {
    const candidate = scoredCandidates[0];
    return {
      action: 'execute',
      capabilityId: capability.id,
      selectedAdapterId: candidate.adapterId,
      selectedCandidate: candidate,  // Include full candidate
      plugin: candidate.pluginType,
      operation: candidate.capability.operation,
      args: candidate.args || {}, // Use args from candidate
      confidence: candidate.confidence,
      candidates: scoredCandidates
    };
  }
  
  // Multiple candidates: check confidence thresholds
  const top1 = scoredCandidates[0];
  const top2 = scoredCandidates[1];
  const delta = top1.confidence - top2.confidence;
  
  // Auto-execute if top candidate is confident enough AND margin is sufficient
  if (top1.confidence >= thresholds.auto_execute_min && delta >= thresholds.delta_min) {
    return {
      action: 'execute',
      capabilityId: capability.id,
      selectedAdapterId: top1.adapterId,
      selectedCandidate: top1,  // Include full candidate
      plugin: top1.pluginType,
      operation: top1.capability.operation,
      args: top1.args || {},  // Use args from candidate
      confidence: top1.confidence,
      candidates: scoredCandidates,
      _thresholdsUsed: thresholds  // For debugging/telemetry
    };
  }
  
  // Otherwise: disambiguate
  const label1 = getAdapterLabel(top1.adapterId, cfg);
  const label2 = getAdapterLabel(top2.adapterId, cfg);
  
  // Get adapter metadata for hints
  const adapter1 = cfg.adapters?.find(a => a.id === top1.adapterId);
  const adapter2 = cfg.adapters?.find(a => a.id === top2.adapterId);
  const tags1 = adapter1?.tags ? `[${adapter1.tags.join(', ')}]` : '';
  const tags2 = adapter2?.tags ? `[${adapter2.tags.join(', ')}]` : '';
  
  // Build richer disambiguation message
  const option1Text = `${label1} ${tags1} - ${Math.round(top1.confidence * 100)}% zhoda`;
  const option2Text = `${label2} ${tags2} - ${Math.round(top2.confidence * 100)}% zhoda`;
  const reasonText = `Môže ísť o viac možností:\n  • ${option1Text}\n  • ${option2Text}\nKtorú zvoliť?`;
  
  return {
    action: 'disambiguate',
    capabilityId: capability.id,
    reason: reasonText,
    options: [
      { 
        adapterId: top1.adapterId, 
        label: label1, 
        confidence: top1.confidence,
        tags: adapter1?.tags || [],
        type: adapter1?.type || ''
      },
      { 
        adapterId: top2.adapterId, 
        label: label2, 
        confidence: top2.confidence,
        tags: adapter2?.tags || [],
        type: adapter2?.type || ''
      }
    ],
    candidates: scoredCandidates
  };
}

/**
 * Log structured telemetry for Planner decisions
 * PII-safe: no secrets, hashed user IDs recommended, user input redacted
 */
function logPlannerDecision({ 
  actor, 
  role, 
  capabilityId, 
  result, 
  candidates = [], 
  profileStack, 
  duration, 
  cfg, 
  userInput, 
  llmIntents = [], 
  usedInDecision = false,
  profileSource = null,
  profileInferred = false
}) {
  const weights = cfg?.planner?.scoring?.weights || {};
  const thresholds = cfg?.planner?.scoring?.thresholds || {};
  
  const telemetry = {
    timestamp: new Date().toISOString(),
    actor: actor || 'unknown', // Consider hashing in production
    role: role || 'unknown',
    userInput: userInput ? redactUserInput(userInput) : null, // PII-safe
    capabilityId: capabilityId || null,
    action: result.action,
    selectedAdapterId: result.selectedAdapterId || null,
    confidence: result.confidence || null,
    candidates: candidates.slice(0, 5).map(c => ({
      adapterId: c.adapterId,
      score: typeof c.score === 'number' ? Math.round(c.score * 1000) / 1000 : null,
      blocked: c.blocked || false
    })),
    profileStack: profileStack ? {
      overlays: (profileStack.overlays || []).map(o => ({
        id: o.id,
        ttlRemaining: o._ttlRemaining || 0
      })),
      primary: profileStack.primary,
      global: profileStack.global
    } : null,
    overlayCount: (profileStack?.overlays || []).length,
    overlayIds: (profileStack?.overlays || []).map(o => o.id),
    profileSource: profileSource || (profileStack?.primary?.id === 'global' ? 'default' : 'unknown'),
    profileInferred: profileInferred,
    finalPrimaryProfileId: profileStack?.primary?.id || 'global',
    thresholds: {
      auto_execute_min: thresholds.auto_execute_min || 0.72,
      delta_min: thresholds.delta_min || 0.10
    },
    weights: {
      semantic_sim: weights.semantic_sim || 0.50,
      keyword_bm25: weights.keyword_bm25 || 0.20,
      tags_match: weights.tags_match || 0.15,
      lexicon_boost: weights.lexicon_boost || 0.15
    },
    llm: {
      intents: llmIntents.slice(0, 3).map(i => ({
        capabilityId: i.capabilityId,
        confidence: Math.round((i.confidence || 0) * 1000) / 1000
      })),
      usedInDecision
    },
    duration_ms: duration
  };
  
  // Log as single JSON line for structured logging systems (e.g., ELK, Splunk)
  logger.info('[PLANNER_TELEMETRY]', telemetry);
}

export {
  plan,
  detectCapability,
  findCandidateAdapters,
  scoreCandidates,
  selectAdapter,
  getAdapterLabel
};
