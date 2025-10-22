// src/router/route.mjs
// Hlavný router: spája RBAC + signals + scorer + disambig

import { resolveRole, filterEligibleDomains } from './rbac.mjs';
import { computeSignals } from './signals.mjs';
import { scoreAndRank } from './scorer.mjs';
import { checkDisambiguation } from './disambig.mjs';

/**
 * Získa semantic similarity (ak je dostupné v ctx)
 * @param {string} message - Správa používateľa
 * @param {Object} domain - Domain objekt
 * @param {Object} ctx - Context (môže obsahovať ctx.semantic)
 * @returns {number} Similarity score 0-1
 */
function getSemanticSimilarity(message, domain, ctx) {
  if (!ctx.semantic?.similarity) {
    return 0; // Semantic engine nie je dostupný
  }

  try {
    // ctx.semantic.similarity(msg, domainName) -> number
    return ctx.semantic.similarity(message, domain.name);
  } catch (e) {
    return 0;
  }
}

/**
 * Získa prior (posledná doména používateľa)
 * @param {Object} ctx - Context (môže obsahovať ctx.lastDomain)
 * @param {string} domainName - Názov domény
 * @returns {number} Prior score 0-1
 */
function getPrior(ctx, domainName) {
  if (!ctx.lastDomain) return 0;

  // Ak lastDomain === domainName -> prior 1, inak 0
  // (jednoduchá verzia; môžeš pridať recency bias)
  return ctx.lastDomain === domainName ? 1 : 0;
}

/**
 * Hlavný routing: vráti najlepšiu doménu alebo žiada disambiguáciu
 * @param {string} message - Správa používateľa
 * @param {Object} config - Celá konfigurácia (assistant.yaml)
 * @param {Object} ctx - Context { role?, semantic?, lastDomain?, requestedCapabilities? }
 * @returns {Object} { domain: string, score: number } alebo { action: "ask_user", ... }
 */
export function route(message, config, ctx = {}) {
  const authPolicies = config.auth || {};
  const routerConfig = config.domains_router || {};
  const allDomains = config.domains || [];

  // 1. RBAC: filter eligible domains
  const userRole = resolveRole(ctx);
  const eligibleDomains = filterEligibleDomains(allDomains, authPolicies, userRole);

  if (eligibleDomains.length === 0) {
    // Žiadna doména nie je dostupná -> fallback
    const fallback = routerConfig.fallback_domain || 'general';
    return { domain: fallback, score: 0, reason: 'no_eligible_domains' };
  }

  if (eligibleDomains.length === 1) {
    // Len 1 eligible doména -> vráť ju
    return { domain: eligibleDomains[0].name, score: 1, reason: 'single_eligible' };
  }

  // 2. Vytvor kandidátov
  const weights = routerConfig.router?.scoring?.weights || {};

  const candidates = eligibleDomains.map(domain => {
    const signals = computeSignals(message, domain, ctx);
    const semantic = getSemanticSimilarity(message, domain, ctx);
    const prior = getPrior(ctx, domain.name);

    return {
      domainName: domain.name,
      semantic,
      signals,
      prior
    };
  });

  // 3. Score a zoraď
  const ranked = scoreAndRank(candidates, weights);

  // 4. Disambiguácia
  const disambig = checkDisambiguation(ranked, routerConfig, allDomains);
  if (disambig) {
    return disambig; // { action: "ask_user", message, options }
  }

  // 5. Vráť najlepšieho kandidáta
  const best = ranked[0];

  if (!best || best.score === 0) {
    // Žiadny kandidát nemá skóre -> fallback
    const fallback = routerConfig.fallback_domain || 'general';
    return { domain: fallback, score: 0, reason: 'no_match' };
  }

  return {
    domain: best.domainName,
    score: best.score,
    reason: 'scored'
  };
}

/**
 * Helper: route s fallback na general
 * @param {string} message - Správa používateľa
 * @param {Object} config - Konfigurácia
 * @param {Object} ctx - Context
 * @returns {Object} { domain: string, score: number } (vždy vráti doménu)
 */
export function routeWithFallback(message, config, ctx = {}) {
  const result = route(message, config, ctx);

  if (result.action === 'ask_user') {
    // Nemôžeme interaktívne pýtať -> fallback
    const fallback = config.domains_router?.fallback_domain || 'general';
    return { domain: fallback, score: 0, reason: 'disambiguation_fallback' };
  }

  return result;
}
