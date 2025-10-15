import fs from 'node:fs';
import { embeddingService } from '../embedding/embedding-service.mjs';

function hasAnyKeyword(text, arr) {
  const t = text.toLowerCase();
  return arr.some(k => t.includes(String(k).toLowerCase()));
}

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
    // fallback to simple heuristic
    const t = text.toLowerCase();
    return candidates.map(c => {
      const s = (c.examples || []).reduce((acc, ex) => acc + (t.includes(String(ex).toLowerCase()) ? 1 : 0), 0);
      return { key: c.domain || c.instance, score: s / Math.max(1, (c.examples || []).length) };
    });
  }
}

export async function pickDomains(input, cfg, actor = null) {
  const dr = cfg.domains_router || {};
  const text = String(input || '');
  const chosen = new Set();
  const isInclusive = dr.multi_domain?.strategy === "inclusive";
  const maxDomains = dr.multi_domain?.max_domains;

  // Enhanced rules processing with multi-domain support
  for (const r of (dr.rules || [])) {
    let matched = false;
    
    if (r.if_any_keywords && hasAnyKeyword(text, r.if_any_keywords)) {
      matched = true;
    } else if (r.if_regex) {
      try { 
        if (new RegExp(r.if_regex).test(text)) matched = true; 
      } catch {}
    }

    if (matched) {
      // Support both single domain and array of domains
      const domains = Array.isArray(r.domain) ? r.domain : [r.domain];
      domains.forEach(d => chosen.add(d));
      
      // Stop after first match if exclusive strategy
      if (!isInclusive) break;
      
      // Check max domains limit
      if (maxDomains && chosen.size >= maxDomains) break;
    }
  }

  // semantic fallback
  if (!chosen.size && dr.semantic?.enabled) {
    const scores = await scoreSemantic(text, dr.semantic.candidates || [], dr.semantic);
    const best = scores.sort((a,b)=>b.score-a.score)[0];
    if (best && best.score >= (dr.semantic.threshold ?? 0.6)) chosen.add(best.key);
  }

  // learning (last_used)
  if (!chosen.size && dr.learning?.enabled) {
    // TODO: načítaj z notes podľa actor; tu len naznačíme hook
  }

  if (!chosen.size) chosen.add(dr.default_domain || (cfg.domains?.[0]?.name));

  return Array.from(chosen);
}
