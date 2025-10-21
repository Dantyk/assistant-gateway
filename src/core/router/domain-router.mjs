import fs from 'node:fs';
import path from 'node:path';
import { embeddingService } from '../embedding/embedding-service.mjs';

/**
 * Auto-extract semantic candidates from domain instruction files
 */
async function extractCandidatesFromDomains(cfg) {
  const candidates = [];
  const instructionsRoot = cfg.instructions_root || './prompts';
  
  for (const domain of (cfg.domains || [])) {
    if (!domain.enabled) continue;
    
    try {
      let instructionText = '';
      
      if (domain.instructions?.file) {
        const filePath = path.join(instructionsRoot, domain.instructions.file);
        instructionText = await fs.promises.readFile(filePath, 'utf-8');
      } else if (domain.instructions?.text) {
        instructionText = domain.instructions.text;
      }
      
      // Extract examples from "Príklady:" or "Examples:" sections
      const exampleMatches = instructionText.match(/(?:Príklady|Examples):\s*\n((?:[-*]\s*.+\n?)+)/gi);
      const examples = [];
      
      if (exampleMatches) {
        for (const match of exampleMatches) {
          const lines = match.split('\n').slice(1); // Skip header line
          for (const line of lines) {
            const cleaned = line.replace(/^[-*]\s*["']?(.+?)["']?\s*→.*$/, '$1').trim();
            if (cleaned && cleaned.length > 3) {
              examples.push(cleaned);
            }
          }
        }
      }
      
      // If no examples found, use first paragraph as description
      if (examples.length === 0) {
        const firstPara = instructionText.split('\n\n')[1]?.trim();
        if (firstPara) examples.push(firstPara.slice(0, 100));
      }
      
      candidates.push({
        domain: domain.name,
        examples: examples.slice(0, 10) // Limit to 10 examples per domain
      });
      
    } catch (error) {
      console.warn(`[domain-router] Failed to extract candidates from ${domain.name}:`, error.message);
    }
  }
  
  return candidates;
}

/**
 * Score candidates using semantic similarity
 */
async function scoreSemantic(text, candidates, semanticConfig) {
  if (!semanticConfig?.provider) {
    // fallback to simple heuristic if no provider configured
    const t = text.toLowerCase();
    return candidates.map(c => {
      const s = (c.examples || []).reduce((acc, ex) => acc + (t.includes(String(ex).toLowerCase()) ? 1 : 0), 0);
      return { key: c.domain || c.instance, score: s / Math.max(1, (c.examples || []).length) };
    });
  }

  try {
    return await embeddingService.findSimilarCandidates(text, candidates, semanticConfig);
  } catch (error) {
    console.error('[domain-router] Embedding service error, falling back to simple matching:', error);
    const t = text.toLowerCase();
    return candidates.map(c => {
      const s = (c.examples || []).reduce((acc, ex) => acc + (t.includes(String(ex).toLowerCase()) ? 1 : 0), 0);
      return { key: c.domain || c.instance, score: s / Math.max(1, (c.examples || []).length) };
    });
  }
}

/**
 * Load cached domain from notes (learning)
 */
async function loadCachedDomain(actor, cfg, notesPlugin) {
  if (!cfg.domains_router?.learning?.enabled || !actor) return null;
  
  const learning = cfg.domains_router.learning;
  const key = learning.notes?.key?.replace('${actor}', actor) || `profile.${actor}.last_domain`;
  
  try {
    if (notesPlugin?.operations?.notes_get) {
      const result = await notesPlugin.operations.notes_get({ key });
      return result?.value || null;
    }
  } catch (error) {
    console.warn('[domain-router] Failed to load cached domain:', error.message);
  }
  
  return null;
}

/**
 * Save domain to cache (learning)
 */
async function saveCachedDomain(actor, domain, cfg, notesPlugin) {
  if (!cfg.domains_router?.learning?.enabled || !actor) return;
  
  const learning = cfg.domains_router.learning;
  const key = learning.notes?.key?.replace('${actor}', actor) || `profile.${actor}.last_domain`;
  
  try {
    if (notesPlugin?.operations?.notes_set) {
      await notesPlugin.operations.notes_set({
        key,
        value: domain,
        tags: ['profile', 'domain', 'cache']
      });
    }
  } catch (error) {
    console.warn('[domain-router] Failed to save cached domain:', error.message);
  }
}

/**
 * AI-first domain picker with semantic change detection
 */
export async function pickDomains(input, cfg, actor = null, notesPlugin = null) {
  const dr = cfg.domains_router || {};
  const text = String(input || '');
  
  // Step 1: Try cached domain (learning)
  const cachedDomain = await loadCachedDomain(actor, cfg, notesPlugin);
  
  // Step 2: Semantic change detection (if cache exists)
  if (cachedDomain && dr.semantic?.enabled) {
    const strategy = dr.learning?.strategy || 'ai_with_cache';
    
    if (strategy === 'ai_with_cache') {
      // Auto-extract candidates if needed
      let candidates = dr.semantic.candidates || [];
      if (dr.semantic.auto_extract_from_domains && candidates.length === 0) {
        candidates = await extractCandidatesFromDomains(cfg);
      }
      
      const scores = await scoreSemantic(text, candidates, dr.semantic);
      const best = scores.sort((a, b) => b.score - a.score)[0];
      
      const threshold = dr.learning?.cache_invalidation?.confidence_threshold ?? 0.70;
      
      // If semantic suggests different domain with high confidence, invalidate cache
      if (best && best.key !== cachedDomain && best.score >= threshold) {
        // Return null to signal AI should decide
        return null;
      }
      
      // Cache is still valid
      return [cachedDomain];
    }
  }
  
  // Step 3: No cache or cache invalidated - let AI decide
  // Return null to signal that AI needs to make the decision
  return null; // AI will decide via system_prompt.md
}

/**
 * Save the domain that AI selected
 */
export async function saveDomainChoice(actor, domain, cfg, notesPlugin) {
  await saveCachedDomain(actor, domain, cfg, notesPlugin);
}
