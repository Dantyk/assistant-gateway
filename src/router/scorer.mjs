// src/router/scorer.mjs
// Lineárne skórovanie kandidátov podľa váh zo scoring.weights

/**
 * Výpočet finálneho skóre pre kandidáta
 * @param {Object} candidate - { domainName, semantic, signals: {keyword, regex, capability}, prior }
 * @param {Object} weights - scoring.weights z config
 * @returns {number} Finálne skóre 0-1
 */
export function computeScore(candidate, weights) {
  let w = {
    semantic_sim: weights.semantic_sim || 0.50,
    keyword_bm25: weights.keyword_bm25 || 0.15,
    prior_last_domain: weights.prior_last_domain || 0.15,
    capability_match: weights.capability_match || 0.20
  };

  const semantic = candidate.semantic || 0;
  const keyword = candidate.signals?.keyword || 0;
  const capability = candidate.signals?.capability || 0;
  const prior = candidate.prior || 0;

  // Ak semantic nie je dostupný (0), prerozdelíme jeho váhu
  if (semantic === 0) {
    const semanticWeight = w.semantic_sim;
    w.semantic_sim = 0;
    // Prerozdelíme medzi keyword (60%) a prior (40%)
    w.keyword_bm25 += semanticWeight * 0.6;
    w.prior_last_domain += semanticWeight * 0.4;
  }

  // Normalizuj váhy (aby súčet bol 1)
  const total = w.semantic_sim + w.keyword_bm25 + w.prior_last_domain + w.capability_match;
  const norm = (val, weight) => (val * weight) / total;

  // Regex je súčasťou keyword skóre (max, nie priemer - silnejší signál vyhráva)
  const regex = candidate.signals?.regex || 0;
  const combinedKeyword = Math.max(keyword, regex);

  const score = 
    norm(semantic, w.semantic_sim) +
    norm(combinedKeyword, w.keyword_bm25) +
    norm(prior, w.prior_last_domain) +
    norm(capability, w.capability_match);

  return Math.max(0, Math.min(1, score));
}

/**
 * Zoradenie kandidátov podľa skóre (zostupne)
 * @param {Array<Object>} candidates - Pole kandidátov s vypočítaným score
 * @returns {Array<Object>} Zoradené kandidáty (najlepší prvý)
 */
export function rankCandidates(candidates) {
  return [...candidates].sort((a, b) => b.score - a.score);
}

/**
 * Výpočet skóre pre všetkých kandidátov a zoradenie
 * @param {Array<Object>} candidates - Pole kandidátov (domainName + features)
 * @param {Object} weights - scoring.weights z config
 * @returns {Array<Object>} Zoradené kandidáty s .score
 */
export function scoreAndRank(candidates, weights) {
  const scored = candidates.map(c => ({
    ...c,
    score: computeScore(c, weights)
  }));

  return rankCandidates(scored);
}
