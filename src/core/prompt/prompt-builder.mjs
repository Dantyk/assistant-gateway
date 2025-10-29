import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import * as memoryStore from '../memory/memory-store.mjs';
import crypto from 'node:crypto';

function read(fp) { try { return fs.readFileSync(fp,'utf8'); } catch { return ''; } }
function abs(base, rel) { return path.resolve(base, rel); }

/**
 * Build prompt from profileStack (capability-based routing).
 * Loads and concatenates prompt fragments in order: primary → global.
 * 
 * @param {object} cfg - Global config
 * @param {object|Array} profileStack - Either {primary, global} or ['smarthome', 'global']
 * @param {Array} [instances] - Instance IDs to include (optional)
 * @returns {string} Concatenated prompt
 */
export function buildPromptFromProfileStack(cfg, profileStack, instances = []) {
  // Extract profile IDs (handle both object and array formats)
  let profileIds = [];
  
  if (Array.isArray(profileStack)) {
    // Legacy array format: ['smarthome', 'global']
    profileIds = profileStack;
  } else if (profileStack && typeof profileStack === 'object') {
    // New object format: {primary: {id, ...}, global: {id, ...}}
    const primary = profileStack.primary;
    const global = profileStack.global;
    
    // Extract ID strings from profile objects
    if (primary && primary.id) {
      profileIds.push(primary.id);
    }
    if (global && global.id && global.id !== primary?.id) {
      // Add global only if different from primary
      profileIds.push(global.id);
    }
  }
  
  const fragments = [];
  const root = process.cwd();
  
  // Load profile prompts (primary → global)
  for (const profileId of profileIds) {
    if (!profileId || typeof profileId !== 'string') {
      console.warn(`[prompt-builder] Skipping invalid profile ID:`, profileId);
      continue;
    }
    
    // Load from prompts/profiles/ (single source of truth)
    const profilePath = abs(root, `prompts/profiles/${profileId}.md`);
    const content = read(profilePath).trim();
    
    if (content) {
      fragments.push(content);
    } else {
      console.warn(`[prompt-builder] Profile prompt not found: ${profilePath}`);
      console.warn(`[prompt-builder] Legacy prompts/domains/ folder has been removed. Use prompts/profiles/ instead.`);
    }
  }
  
  // Load instance prompts
  for (const instId of instances) {
    const instrFile = abs(root, `prompts/instances/${instId}.md`);
    const md = read(instrFile).trim();
    if (md) fragments.push(md);
  }
  
  return fragments.join('\n\n').trim();
}

/**
 * Build prompt from planResult (uses profileStack from Planner).
 * 
 * @param {object} planResult - Result from plan() function
 * @param {object} cfg - Global config
 * @returns {string} Final prompt string
 */
export function getPromptForPlan(planResult, cfg) {
  const { profileStack, selectedAdapterId } = planResult;
  const instances = selectedAdapterId ? [selectedAdapterId] : [];
  
  return buildPromptFromProfileStack(cfg, profileStack, instances);
}

/**
 * Build prompt for domain (DEPRECATED - use buildPromptFromProfileStack).
 * Kept for backward compatibility.
 * 
 * @deprecated Use buildPromptFromProfileStack with profile names instead
 */
export function buildPromptForDomain(cfg, domainName, instances) {
  const root = cfg.instructions_root || process.cwd();
  const d = (cfg.domains || []).find(x => x.name === domainName);
  if (!d) throw new Error(`Domain not found: ${domainName}`);

  console.warn(`[prompt-builder] buildPromptForDomain is deprecated. Use buildPromptFromProfileStack instead.`);

  const domMd = d.instructions?.file ? read(abs(root, d.instructions.file)).trim() : '';
  const instMds = [];
  for (const instId of (instances || [])) {
    const pin = (cfg.adapters || cfg.instances || []).find(p => p.id === instId);
    if (!pin) continue;
    
    const instrFile = abs(process.cwd(), `prompts/instances/${instId}.md`);
    const md = read(instrFile).trim();
    if (md) instMds.push(md);
  }

  const toolsLine = d.tool_prefixes?.length
    ? `\n\n**Nástroje (pref.):** ${d.tool_prefixes.map(t=>'`'+t+'`').join(', ')}`
    : '';

  return [domMd, ...instMds, toolsLine].filter(Boolean).join('\n\n').trim();
}

/**
 * Build profile memory fragment for injection into prompt
 * Combines summary + recent events + semantically relevant events
 * 
 * @param {string} actor - Actor/user ID
 * @param {string} profileId - Profile ID
 * @param {string} userInput - Current user input (for semantic search)
 * @param {object} cfg - Global config
 * @returns {Promise<string>} Markdown memory fragment
 */
export async function buildProfileMemoryFragment(actor, profileId, userInput, cfg) {
  if (!actor || !profileId) {
    return ''; // Skip if missing required params
  }
  
  const memCfg = cfg.memory || {};
  const recencyEvents = memCfg.recency_events || 5;
  const semanticTopK = memCfg.semantic_top_k || 3;
  const minScore = memCfg.min_score || 0.3;
  
  try {
    // Fetch summary, recent events, and semantic matches in parallel
    const [summary, recents, semantic] = await Promise.all([
      memoryStore.getSummary({ actor, profileId, cfg }),
      memoryStore.getRecents({ actor, profileId, limit: recencyEvents, cfg }),
      memoryStore.semanticSearch({ 
        actor, 
        profileId, 
        query: userInput, 
        topK: semanticTopK, 
        minScore,
        cfg
      })
    ]);
    
    // Merge and deduplicate events by content hash
    const eventMap = new Map();
    
    // Add semantic results with higher weight
    for (const event of semantic) {
      const hash = contentHash(event.value || event.text || '');
      if (!eventMap.has(hash)) {
        eventMap.set(hash, {
          ...event,
          semScore: event.score || 0,
          recencyWeight: 0
        });
      }
    }
    
    // Add recent events with recency weight
    for (let i = 0; i < recents.length; i++) {
      const event = recents[i];
      const hash = contentHash(event.value || event.text || '');
      const recencyWeight = (recents.length - i) / recents.length; // 1.0 for newest, approaching 0 for oldest
      
      if (eventMap.has(hash)) {
        // Update recency weight if event already exists
        eventMap.get(hash).recencyWeight = recencyWeight;
      } else {
        eventMap.set(hash, {
          ...event,
          semScore: 0,
          recencyWeight
        });
      }
    }
    
    // Rank by combined score: 0.6*semantic + 0.4*recency
    const rankedEvents = Array.from(eventMap.values())
      .map(event => ({
        ...event,
        combinedScore: (event.semScore * 0.6) + (event.recencyWeight * 0.4)
      }))
      .sort((a, b) => b.combinedScore - a.combinedScore)
      .slice(0, Math.max(recencyEvents, semanticTopK)); // Keep top N
    
    // Build markdown fragment
    const lines = [`## Profile Memory — ${profileId}`, ''];
    
    if (summary) {
      lines.push('### Summary');
      lines.push(summary);
      lines.push('');
    }
    
    if (rankedEvents.length > 0) {
      lines.push('### Relevant Context');
      for (const event of rankedEvents) {
        const text = event.value || event.text || '';
        const scoreInfo = event.semScore > 0 
          ? ` (relevance: ${(event.semScore * 100).toFixed(0)}%)`
          : '';
        lines.push(`- ${text}${scoreInfo}`);
      }
      lines.push('');
    }
    
    return lines.join('\n');
    
  } catch (error) {
    console.error(`[prompt-builder] Failed to build memory fragment:`, error.message);
    return ''; // Return empty string on error
  }
}

/**
 * Hash content for deduplication
 */
function contentHash(text) {
  return crypto.createHash('sha256').update(text.trim()).digest('hex').substring(0, 16);
}
