function hasAnyKeyword(text, arr) {
  const t = text.toLowerCase();
  return arr.some(k => t.includes(String(k).toLowerCase()));
}

function pickSingle(domainCfg, input) {
  const text = String(input || '');
  const r = domainCfg.router || {};
  for (const rule of (r.rules || [])) {
    if (rule.if_any_keywords && hasAnyKeyword(text, rule.if_any_keywords)) return rule.instance;
    if (rule.if_regex) {
      try { if (new RegExp(rule.if_regex).test(text)) return rule.instance; } catch {}
    }
  }
  // semantic fallback (heuristika)
  if (r.semantic?.enabled) {
    const t = text.toLowerCase();
    const cand = (r.semantic.candidates || [])
      .map(c => {
        const s = (c.examples || []).reduce((acc, ex) => acc + (t.includes(String(ex).toLowerCase()) ? 1 : 0), 0);
        return { inst: c.instance, score: s / Math.max(1,(c.examples||[]).length) };
      })
      .sort((a,b)=>b.score-a.score)[0];
    if (cand && cand.score >= (r.semantic.threshold ?? 0.65)) return cand.inst;
  }
  // learning hook: TODO
  return r.default_instance;
}

export function pickInstancesForDomain(domainCfg, input) {
  const text = String(input || '');
  const r = domainCfg.router || {};
  if (r.multi_target?.enabled) {
    const selected = new Set();
    for (const d of (r.multi_target.detectors || [])) {
      if (d.instance && hasAnyKeyword(text, d.keywords_any || [])) selected.add(d.instance);
    }
    if (selected.size) return Array.from(selected);
  }
  return [pickSingle(domainCfg, text)];
}
