// ============================================================================
// DEPRECATED: instance-router.mjs
// ============================================================================
// This module implements legacy domain-based instance routing.
// **DO NOT USE IN NEW CODE**
//
// Replaced by: capability-based routing in planner.mjs
// Migration guide: Use adapter registry and profile resolution instead
// 
// This file is kept only for backward compatibility and will be removed
// in a future version.
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { embeddingService } from '../embedding/embedding-service.mjs';

let _deprecationWarned = false;

function warnDeprecation() {
  if (!_deprecationWarned) {
    console.warn('\x1b[33m[DEPRECATED]\x1b[0m instance-router.mjs is deprecated. Migrate to capability-based routing with adapters.');
    _deprecationWarned = true;
  }
}

/**
 * Auto-extract semantic candidates from instance configs/lexicons
 */
async function extractCandidatesFromInstances(domainCfg, cfg) {
  warnDeprecation();
  const candidates = [];
  
  for (const pluginId of (domainCfg.instances || [])) {
    try {
      const pluginCfg = cfg.instances?.find(p => p.id === pluginId);
      if (!pluginCfg?.path) continue;
      
      const examples = [];
      
      // Try to load lexicon.yaml
      const lexiconPath = path.join(pluginCfg.path, 'lexicon.yaml');
      if (fs.existsSync(lexiconPath)) {
        const lexicon = yaml.load(await fs.promises.readFile(lexiconPath, 'utf-8'));
        
        // Extract item names/labels as examples
        if (lexicon?.items) {
          for (const item of Object.values(lexicon.items)) {
            if (item.label) examples.push(item.label);
            if (item.location) examples.push(`${item.location}`);
            if (item.tags) examples.push(...item.tags);
          }
        }
        
        // Extract locations
        if (lexicon?.locations) {
          examples.push(...Object.values(lexicon.locations));
        }
      }
      
      // Try to load config.yaml for additional context
      const configPath = path.join(pluginCfg.path, 'config.yaml');
      if (fs.existsSync(configPath)) {
        const config = yaml.load(await fs.promises.readFile(configPath, 'utf-8'));
        
        // Extract name/description
        if (config?.name) examples.push(config.name);
        if (config?.description) examples.push(config.description);
      }
      
      // Try to load instructions.md
      const instructionsPath = path.join(pluginCfg.path, 'instructions.md');
      if (fs.existsSync(instructionsPath)) {
        const instructions = await fs.promises.readFile(instructionsPath, 'utf-8');
        
        // Extract first paragraph as context
        const firstPara = instructions.split('\n\n')[0]?.trim();
        if (firstPara) examples.push(firstPara.slice(0, 100));
      }
      
      if (examples.length > 0) {
        candidates.push({
          instance: pluginId,
          examples: [...new Set(examples)].slice(0, 15) // Dedupe and limit
        });
      }
      
    } catch (error) {
      console.warn(`[instance-router] Failed to extract candidates from ${pluginId}:`, error.message);
    }
  }
  
  return candidates;
}

/**
 * Score candidates using semantic similarity
 */
async function scoreSemantic(text, candidates, semanticConfig) {
  if (!semanticConfig?.provider) {
    const t = text.toLowerCase();
    return candidates.map(c => {
      const s = (c.examples || []).reduce((acc, ex) => acc + (t.includes(String(ex).toLowerCase()) ? 1 : 0), 0);
      return { key: c.instance, score: s / Math.max(1, (c.examples || []).length) };
    });
  }

  try {
    return await embeddingService.findSimilarCandidates(text, candidates, semanticConfig);
  } catch (error) {
    console.error('[instance-router] Embedding service error:', error);
    const t = text.toLowerCase();
    return candidates.map(c => {
      const s = (c.examples || []).reduce((acc, ex) => acc + (t.includes(String(ex).toLowerCase()) ? 1 : 0), 0);
      return { key: c.instance, score: s / Math.max(1, (c.examples || []).length) };
    });
  }
}

/**
 * AI-first instance picker with semantic change detection
 */
async function pickSingle(domainCfg, cfg, input, cachedInstance = null) {
  const text = String(input || '');
  const r = domainCfg.router || {};
  
  // Step 1: Try cached instance
  if (cachedInstance && r.semantic?.enabled) {
    // Auto-extract candidates if needed
    let candidates = r.semantic.candidates || [];
    if (r.semantic.auto_extract_from_instances && candidates.length === 0) {
      candidates = await extractCandidatesFromInstances(domainCfg, cfg);
    }
    
    const scores = await scoreSemantic(text, candidates, r.semantic);
    const best = scores.sort((a, b) => b.score - a.score)[0];
    
    const threshold = r.semantic.threshold ?? 0.70;
    
    // If semantic suggests different instance with high confidence, invalidate cache
    if (best && best.key !== cachedInstance && best.score >= threshold) {
      return null; // Let AI decide
    }
    
    // Cache is still valid
    return cachedInstance;
  }
  
  // Step 2: No cache or cache invalidated - let AI decide
  return null; // AI will decide via domain instructions
}

export async function pickInstancesForDomain(domainCfg, cfg, input, cachedInstance = null) {
  warnDeprecation();
  const instance = await pickSingle(domainCfg, cfg, input, cachedInstance);
  
  // If null, AI needs to decide - return null to signal this
  if (instance === null) return null;
  
  return [instance];
}
