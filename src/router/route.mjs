// src/router/route.mjs
// Hlavný router: spája RBAC + signals + prior + capability + semantic + scorer + disambig

import { loadConfig } from '../core/loader.mjs';
import { resolveRole, filterEligibleDomains } from './rbac.mjs';
import { computeSignals } from './signals.mjs';
import { scoreAndRank } from './scorer.mjs';
import { checkDisambiguation } from './disambig.mjs';

/**
 * Získaj semantic similarity (ak je dostupná v ctx).
 * Môže byť asynchrónna.
 */
async function getSemanticSimilarity(message, domainObj, ctx) {
  if (!ctx?.semantic?.similarity) return 0;
  try {
    // Preferuj volanie s objektom domény; fallback na názov
    const res = await ctx.semantic.similarity(message, domainObj || domainObj?.name || '');
    return typeof res === 'number' ? res : 0;
  } catch {
    return 0;
  }
}

/**
 * Získaj prior poslednej domény.
 * Podporuje:
 *  - ctx.lastDomain === "my-intranet" (sync)
 *  - ctx.priors.lastDomain(actor) -> Promise<string|null> (async)
 */
async function getPrior(ctx, domainName) {
  if (!ctx) return 0;

  // sync forma
  if (ctx.lastDomain && typeof ctx.lastDomain === 'string') {
    return ctx.lastDomain === domainName ? 1 : 0;
  }

  // async forma cez priors
  if (ctx.priors?.lastDomain && ctx.actor) {
    try {
      const last = await ctx.priors.lastDomain(ctx.actor);
      return last === domainName ? 1 : 0;
    } catch {
      return 0;
    }
  }
  return 0;
}

/**
 * Jednoduchý capability gating:
 * - ak sa v texte nachádza čokoľvek z `deny` → 0
 * - ak `allow` nie je prázdne:
 *     - aspoň jedna allow kapacita v texte → 1
 *     - inak → 0.5 (neisté)
 * - ak allow prázdne → 1 (neutrálny)
 * Možné prepísať cez ctx.capabilities.match(domainObj, message) (ak je k dispozícii).
 */
function capabilityMatch(message, domainObj, ctx) {
  if (ctx?.capabilities?.match) {
    // umožníš plugovať presný matcher podľa pluginov
    try {
      const v = ctx.capabilities.match(domainObj, message);
      const num = Number(v);
      return Number.isFinite(num) ? num : 0;
    } catch {
      /* fallthrough */
    }
  }

  const caps = domainObj?.signals?.capabilities || {};
  const allow = Array.isArray(caps.allow) ? caps.allow : [];
  const deny  = Array.isArray(caps.deny)  ? caps.deny  : [];

  const msg = String(message || '').toLowerCase();
  const includesAny = (arr) => arr.some(t => msg.includes(String(t || '').toLowerCase()));

  if (deny.length && includesAny(deny)) return 0;
  if (allow.length) return includesAny(allow) ? 1 : 0.5;
  return 1;
}

/**
 * Načítaj config, ak nebol dodaný.
 */
function ensureConfig(configMaybe) {
  if (configMaybe && typeof configMaybe === 'object') return configMaybe;
  return loadConfig(); // použije src/core/loader.mjs (config/assistant.yaml)
}

/**
 * Hlavný routing: vráti najlepšiu doménu alebo žiada disambiguáciu.
 * Kompatibilita:
 *  - route(message, ctx)  -> sám načíta config
 *  - route(message, config, ctx)
 */
export async function route(message, configOrCtx, ctxMaybe) {
  // Overload: rozlíš či druhý argument je config alebo rovno ctx
  let config, ctx;
  if (ctxMaybe === undefined) {
    // volanie: route(message, ctx)
    ctx = configOrCtx || {};
    config = ensureConfig(null);
  } else {
    // volanie: route(message, config, ctx)
    config = ensureConfig(configOrCtx);
    ctx = ctxMaybe || {};
  }

  const routerConfig = config.domains_router || {};
  const allDomains = Array.isArray(config.domains) ? config.domains : [];

  // 1) RBAC pre-filter
  const userRole = resolveRole(ctx); // implementované v rbac.mjs (napr. ctx.role || 'guest')
  const eligibleDomains = filterEligibleDomains(allDomains, config.auth || {}, userRole);

  if (!eligibleDomains.length) {
    const fallback = routerConfig.fallback_domain || 'general';
    return { domain: fallback, score: 0, reason: 'no_eligible_domains', all: [] };
  }
  if (eligibleDomains.length === 1) {
    return { domain: eligibleDomains[0].name, score: 1, reason: 'single_eligible', all: [
      { domainName: eligibleDomains[0].name, score: 1, semantic: 0, signals: 0, prior: 1, capability: 1 }
    ] };
  }

  // 2) Kandidáti a skóre z čiastkov
  const weights = routerConfig.router?.scoring?.weights || {};
  const candidates = [];
  for (const domainObj of eligibleDomains) {
    const [signals, semantic, prior] = await Promise.all([
      Promise.resolve(computeSignals(message, domainObj, ctx) || { keyword: 0, regex: 0, capability: 0 }),
      getSemanticSimilarity(message, domainObj, ctx),
      getPrior(ctx, domainObj.name)
    ]);

    // Normalizuj signály na čísla a drž objektový tvar očakávaný scorerom
    const s = {
      keyword: Number(signals?.keyword) || 0,
      regex: Number(signals?.regex) || 0,
      capability: Number(signals?.capability) || 0
    };

    candidates.push({
      domainName: domainObj.name,
      semantic: Number(semantic) || 0,
      signals: s,
      prior: Number(prior) || 0
    });
  }

  // 3) Score & rank
  const ranked = scoreAndRank(candidates, weights); // očakáva polia: semantic, signals, prior, capability

  // 4) Disambiguácia (ak je zapnutá a top-2 sú blízko)
  const disambig = checkDisambiguation(ranked, routerConfig, allDomains);
  if (disambig) {
    // očakávaný tvar: { action: "ask_user", message, options, all? }
    if (!disambig.all) disambig.all = ranked;
    return disambig;
  }

  // 5) Výsledok alebo fallback
  const best = ranked[0];
  if (!best || !(best.score > 0)) {
    const fallback = routerConfig.fallback_domain || 'general';
    return { domain: fallback, score: 0, reason: 'no_match', all: ranked };
  }
  return { domain: best.domainName, score: best.score, reason: 'scored', all: ranked };
}

/**
 * Helper: route s tvrdým fallbackom na general ak príde disambiguation.
 * (užitočné v neinteraktívnom režime)
 */
export async function routeWithFallback(message, configOrCtx, ctxMaybe) {
  const res = await route(message, configOrCtx, ctxMaybe);
  if (res?.action === 'ask_user') {
    const config = ctxMaybe === undefined ? ensureConfig(null) : ensureConfig(configOrCtx);
    const fb = config?.domains_router?.fallback_domain || 'general';
    return { domain: fb, score: 0, reason: 'disambiguation_fallback', all: res.all || [] };
  }
  return res;
}

export default { route, routeWithFallback };
