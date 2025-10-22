// src/router/signals.mjs
// Výpočet keyword/regex skóre (BM25-ish pre keywords)

/**
 * Jednoduché BM25-podobné skórovanie pre keywords
 * @param {string} text - Vstupný text (lowercase)
 * @param {Array<string>} keywords - Zoznam keywords (lowercase)
 * @param {number} k1 - BM25 parameter (default 1.5)
 * @param {number} b - BM25 parameter (default 0.75)
 * @returns {number} Skóre 0-1
 */
function bm25Score(text, keywords, k1 = 1.5, b = 0.75) {
  if (!keywords || keywords.length === 0) return 0;

  const tokens = text.split(/\s+/);
  const docLen = tokens.length;
  const avgDocLen = 10; // predpokladaná priemerná dĺžka

  let totalScore = 0;
  let matchedKeywords = 0;

  for (const kw of keywords) {
    // Match logika:
    // 1) Token obsahuje keyword (substring)
    // 2) Keyword obsahuje token (substring)
    // 3) Spoločný prefix ≥ 5 znakov (stem matching pre slovenčinu)
    const tf = tokens.filter(t => {
      if (t.includes(kw) || kw.includes(t)) return true;
      // Common prefix check (min 5 chars)
      const minLen = Math.min(t.length, kw.length);
      if (minLen < 5) return false;
      for (let i = 0; i < minLen; i++) {
        if (t[i] !== kw[i]) return i >= 5;
      }
      return minLen >= 5;
    }).length;
    if (tf === 0) continue;

    matchedKeywords++;

    // Zjednodušené BM25 (bez IDF, lebo nemáme korpus)
    const norm = (k1 * ((1 - b) + b * (docLen / avgDocLen)));
    const score = (tf * (k1 + 1)) / (tf + norm);
    totalScore += score;
  }

  if (matchedKeywords === 0) return 0;

  // Normalizuj: každý matchnutý keyword prispeje max ~1.0
  // Finálne skóre: min(1, avg_score_per_matched_kw * boost)
  const avgScore = totalScore / matchedKeywords;
  const boost = Math.min(1, matchedKeywords / 3); // boost ak matchlo viac keywords
  
  return Math.min(1, avgScore * (0.5 + boost));
}

/**
 * Regex matching skóre
 * @param {string} text - Vstupný text
 * @param {Array<string>} regexPatterns - Pole regex patterns (strings)
 * @returns {number} Skóre 0-1 (% matchnutých patterns)
 */
function regexScore(text, regexPatterns) {
  if (!regexPatterns || regexPatterns.length === 0) return 0;

  let matchCount = 0;
  for (const pattern of regexPatterns) {
    try {
      const regex = new RegExp(pattern, 'i');
      if (regex.test(text)) {
        matchCount++;
      }
    } catch (e) {
      // Neplatný regex - ignoruj
    }
  }

  return matchCount / regexPatterns.length;
}

/**
 * Capability matching skóre
 * @param {Array<string>} requestedCaps - Capabilities v requeste (ak sú dostupné)
 * @param {Object} domainSignals - domain.signals (obsahuje capabilities.allow/deny)
 * @returns {number} Skóre 0-1
 */
function capabilityScore(requestedCaps, domainSignals) {
  if (!requestedCaps || requestedCaps.length === 0) return 0;
  if (!domainSignals?.capabilities) return 0;

  const allowed = domainSignals.capabilities.allow || [];
  const denied = domainSignals.capabilities.deny || [];

  let score = 0;
  for (const cap of requestedCaps) {
    if (denied.includes(cap)) {
      score -= 1; // Penalty za zakázanú capability
    } else if (allowed.includes(cap)) {
      score += 1;
    }
  }

  // Normalizuj na 0-1
  const maxScore = requestedCaps.length;
  return Math.max(0, Math.min(1, (score + maxScore) / (2 * maxScore)));
}

/**
 * Hlavná funkcia: výpočet signals skóre pre doménu
 * @param {string} message - Používateľská správa
 * @param {Object} domain - Domain objekt z config
 * @param {Object} ctx - Context (môže obsahovať requestedCapabilities)
 * @returns {Object} { keyword: number, regex: number, capability: number }
 */
export function computeSignals(message, domain, ctx = {}) {
  const text = message.toLowerCase();
  const signals = domain.signals || {};

  const positiveKw = signals.keywords?.positive || [];
  const negativeKw = signals.keywords?.negative || [];
  const regexPatterns = signals.regex || [];

  // Keyword skóre: pozitívne pridávajú, negatívne odoberajú
  const posScore = bm25Score(text, positiveKw);
  const negScore = bm25Score(text, negativeKw);
  const keywordScore = Math.max(0, posScore - negScore);

  // Regex skóre
  const rxScore = regexScore(text, regexPatterns);

  // Capability skóre (ak ctx obsahuje requestedCapabilities)
  const capScore = capabilityScore(ctx.requestedCapabilities, signals);

  return {
    keyword: keywordScore,
    regex: rxScore,
    capability: capScore
  };
}
