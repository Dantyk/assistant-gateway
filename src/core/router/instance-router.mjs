import { embeddingService } from '../embedding/embedding-service.mjs';

function hasAnyKeyword(text, arr) {
  const t = text.toLowerCase();
  return arr.some(k => t.includes(String(k).toLowerCase()));
}

async function pickSingle(domainCfg, input) {
  const text = String(input || '');
  const r = domainCfg.router || {};
  for (const rule of (r.rules || [])) {
    if (rule.if_any_keywords && hasAnyKeyword(text, rule.if_any_keywords)) return rule.instance;
    if (rule.if_regex) {
      try { if (new RegExp(rule.if_regex).test(text)) return rule.instance; } catch {}
    }
  }
  // semantic fallback using embeddings
  if (r.semantic?.enabled) {
    try {
      if (r.semantic?.provider) {
        const scores = await embeddingService.findSimilarCandidates(text, r.semantic.candidates || [], r.semantic);
        const best = scores.sort((a,b)=>b.score-a.score)[0];
        if (best && best.score >= (r.semantic.threshold ?? 0.65)) return best.key;
      } else {
        // fallback to simple heuristic
        const t = text.toLowerCase();
        const cand = (r.semantic.candidates || [])
          .map(c => {
            const s = (c.examples || []).reduce((acc, ex) => acc + (t.includes(String(ex).toLowerCase()) ? 1 : 0), 0);
            return { inst: c.instance, score: s / Math.max(1,(c.examples||[]).length) };
          })
          .sort((a,b)=>b.score-a.score)[0];
        if (cand && cand.score >= (r.semantic.threshold ?? 0.65)) return cand.inst;
      }
    } catch (error) {
      console.error('[instance-router] Embedding service error, falling back to simple matching:', error);
      // fallback to simple heuristic
      const t = text.toLowerCase();
      const cand = (r.semantic.candidates || [])
        .map(c => {
          const s = (c.examples || []).reduce((acc, ex) => acc + (t.includes(String(ex).toLowerCase()) ? 1 : 0), 0);
          return { inst: c.instance, score: s / Math.max(1,(c.examples||[]).length) };
        })
        .sort((a,b)=>b.score-a.score)[0];
      if (cand && cand.score >= (r.semantic.threshold ?? 0.65)) return cand.inst;
    }
  }
  // learning hook: TODO
  return r.default_instance;
}

export async function pickInstancesForDomain(domainCfg, input) {
  const text = String(input || '');
  const r = domainCfg.router || {};
  if (r.multi_target?.enabled) {
    const selected = new Set();
    for (const d of (r.multi_target.detectors || [])) {
      if (d.instance && hasAnyKeyword(text, d.keywords_any || [])) selected.add(d.instance);
    }
    if (selected.size) return Array.from(selected);
  }
  return [await pickSingle(domainCfg, text)];
}
