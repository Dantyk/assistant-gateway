// src/router/disambig.mjs
// Disambiguácia: vracia {action:"ask_user"} ak delta < margin

/**
 * Interpoluje template s hodnotami
 * @param {string} template - Template string s {{placeholder}}
 * @param {Object} values - { placeholder: value }
 * @returns {string}
 */
function interpolate(template, values) {
  let result = template;
  for (const [key, val] of Object.entries(values)) {
    result = result.replace(new RegExp(`\\{\\{${key}\\}\\}`, 'g'), val);
  }
  return result;
}

/**
 * Vytvorí používateľsky čitateľný zoznam kandidátov
 * @param {Array<Object>} candidates - Top kandidáti
 * @returns {string} Napr. "my-smarthome (85%), my-intranet (79%)"
 */
function formatCandidates(candidates) {
  return candidates
    .map(c => `${c.domainName} (${Math.round(c.score * 100)}%)`)
    .join(', ');
}

/**
 * Extrahuje disambiguation hints z doménových signals
 * @param {Object} domain - Domain objekt z config
 * @returns {Array<string>} Pole hints
 */
function extractHints(domain) {
  return domain.signals?.disambiguation_hints || [];
}

/**
 * Disambiguácia: kontroluje margin medzi top 2 kandidátmi
 * @param {Array<Object>} rankedCandidates - Zoradené kandidáty (najlepší prvý)
 * @param {Object} config - domains_router config (obsahuje disambiguation)
 * @param {Array<Object>} allDomains - Všetky domény z config (pre hints)
 * @returns {Object|null} { action: "ask_user", message, options } alebo null
 */
export function checkDisambiguation(rankedCandidates, config, allDomains = []) {
  const disambigConfig = config.disambiguation || {};

  if (!disambigConfig.enabled) {
    return null; // Disambiguácia vypnutá
  }

  if (rankedCandidates.length < 2) {
    return null; // Len 1 kandidát -> žiadna disambiguácia
  }

  const [best, second] = rankedCandidates;
  const delta = best.score - second.score;
  const threshold = disambigConfig.ask_if_margin_below || 0.06;

  if (delta >= threshold) {
    return null; // Rozdiel je dostatočný -> žiadna disambiguácia
  }

  // Delta < threshold -> potrebná disambiguácia

  const template = disambigConfig.template || 
    'Vyzerá, že môže ísť o viac oblastí: {{candidates}}. Mám to riešiť skôr ako **{{option_a}}** alebo **{{option_b}}**?';

  // Nájdi hints pre top 2 domény
  const bestDomain = allDomains.find(d => d.name === best.domainName);
  const secondDomain = allDomains.find(d => d.name === second.domainName);

  const hints = [
    ...extractHints(bestDomain),
    ...extractHints(secondDomain)
  ].filter(Boolean);

  const message = interpolate(template, {
    candidates: formatCandidates([best, second]),
    option_a: best.domainName,
    option_b: second.domainName
  });

  return {
    action: 'ask_user',
    message: hints.length > 0 ? `${message}\n\n**Hints:**\n${hints.map(h => `- ${h}`).join('\n')}` : message,
    options: [
      { domain: best.domainName, score: best.score },
      { domain: second.domainName, score: second.score }
    ],
    delta
  };
}
