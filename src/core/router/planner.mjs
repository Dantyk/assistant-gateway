// src/core/router/planner.mjs
// Capability-based routing planner: Intent → Capability → ACL → Profile Stack → Scoring → Selection

import { embeddingService } from '../embedding/embedding-service.mjs';
import { redactUserInput } from '../telemetry/redact.mjs';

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
 * Main planning function: Intent → Capability → Adapter selection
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
  
  // Step 1: Intent → Capability mapping
  const capability = await detectCapability(text, intent, cfg);
  if (!capability) {
    const result = {
      action: 'no_capability',
      reason: 'Neviem určiť, čo máte na mysli. Skúste inú formuláciu.'
    };
    logPlannerDecision({ actor: user, role, result, duration: Date.now() - startTime, cfg, userInput: text });
    return result;
  }

  // Step 2: Resolve profile stack
  const profileStack = await resolveProfileStack({ text, user, context });

  // Step 3: Find candidate adapters providing this capability
  const candidates = await findCandidateAdapters(capability, profileStack, cfg);
  
  if (candidates.length === 0) {
    const result = {
      action: 'no_capability',
      capabilityId: capability.id,
      reason: `Nemám prístup k funkcii "${capability.id}". Žiadny adapter túto schopnosť neposkytuje.`
    };
    logPlannerDecision({ actor: user, role, capabilityId: capability.id, result, candidates: [], duration: Date.now() - startTime, cfg, userInput: text });
    return result;
  }

  // Step 4: ACL filtering
  const allowedCandidates = await filterByACL(candidates, user, capability, cfg, context);
  
  if (allowedCandidates.length === 0) {
    const result = {
      action: 'forbidden',
      capabilityId: capability.id,
      reason: `Nemáte oprávnenie na túto akciu (${capability.id}).`
    };
    logPlannerDecision({ 
      actor: user, 
      role, 
      capabilityId: capability.id, 
      result, 
      candidates: candidates.map(c => ({ adapterId: c.adapterId, blocked: true })),
      duration: Date.now() - startTime, 
      cfg,
      userInput: text
    });
    return result;
  }

  // Step 5: Scoring & ranking
  const scoredCandidates = await scoreCandidates(allowedCandidates, text, profileStack, cfg);

  // Check if we have zero candidates after scoring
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
      capabilityId: capability.id, 
      result, 
      candidates: [],
      profileStack,
      duration: Date.now() - startTime,
      cfg,
      userInput: text
    });
    return result;
  }

  // Step 6: Selection logic
  const result = selectAdapter(scoredCandidates, capability, cfg);
  
  // Telemetry: log decision with full context
  logPlannerDecision({ 
    actor: user, 
    role, 
    capabilityId: capability.id, 
    result, 
    candidates: scoredCandidates.map(c => ({ adapterId: c.adapterId, score: c.confidence })),
    profileStack,
    duration: Date.now() - startTime,
    cfg,
    userInput: text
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
    
    // 3. Tag affinity (overlap between adapter tags and profile tags)
    tagAffinityScore = calculateTagAffinity(candidate.tags, candidate.profileTags);
    
    // 4. Lexicon matching (for openhab - check if text mentions room/device names)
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
      lexiconScore * normalizedWeights.lexicon
    );
    
    scored.push({
      ...candidate,
      scores: {
        semantic: semanticScore,
        keyword: keywordScore,
        tagAffinity: tagAffinityScore,
        lexicon: lexiconScore,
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
 * Calculate tag affinity (Jaccard similarity)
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
      plugin: candidate.pluginType,
      operation: candidate.capability.operation,
      args: {}, // Will be filled by dispatcher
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
      plugin: top1.pluginType,
      operation: top1.capability.operation,
      args: {},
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
function logPlannerDecision({ actor, role, capabilityId, result, candidates = [], profileStack, duration, cfg, userInput }) {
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
      primary: profileStack.primary,
      global: profileStack.global
    } : null,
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
    duration_ms: duration
  };
  
  // Log as single JSON line for structured logging systems (e.g., ELK, Splunk)
  console.log('[PLANNER_TELEMETRY]', JSON.stringify(telemetry));
}

export {
  plan,
  detectCapability,
  findCandidateAdapters,
  scoreCandidates,
  selectAdapter,
  getAdapterLabel
};
