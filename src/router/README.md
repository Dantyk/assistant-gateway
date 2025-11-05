# Router Modules (legacy)

> Note: This router is maintained for specialized/legacy scenarios. The primary runtime path uses the capability-based Planner with Profiles (see ARCHITECTURE.md and PROFILES.md). Keep using these modules only if you explicitly wire them for custom routing.

Policy-aware routing pre Assistant Gateway s RBAC, signals (keywords/regex/capabilities), scoring a disambiguáciou.

## Moduly

### `rbac.mjs` - Role-Based Access Control
**Pre-filter** eligible domains podľa `auth.policies` a používateľskej roly.

```javascript
import { resolveRole, filterEligibleDomains, isInstanceAllowed } from './rbac.mjs';

const role = resolveRole(ctx); // 'admin', 'parent', 'kid', 'guest'
const eligible = filterEligibleDomains(allDomains, authPolicies, role);
```

### `signals.mjs` - Keyword/Regex/Capability Scoring
Výpočet **signals skóre** (BM25-ish pre keywords).

```javascript
import { computeSignals } from './signals.mjs';

const signals = computeSignals(message, domain, ctx);
// → { keyword: 0.75, regex: 0.5, capability: 0.8 }
```

### `scorer.mjs` - Lineárne skórovanie
Kombinácia váh zo `scoring.weights` (semantic, keyword, prior, capability).

```javascript
import { scoreAndRank } from './scorer.mjs';

const ranked = scoreAndRank(candidates, weights);
// → [{ domainName: 'my-smarthome', score: 0.85 }, ...]
```

### `disambig.mjs` - Disambiguácia
Vracia `{ action: "ask_user" }` ak delta medzi top 2 < margin.

```javascript
import { checkDisambiguation } from './disambig.mjs';

const result = checkDisambiguation(rankedCandidates, config, allDomains);
// → { action: "ask_user", message: "...", options: [...] } | null
```

### `route.mjs` - Hlavný router
Spája všetko: RBAC → candidates → signals → score → disambig → fallback.

```javascript
import { route, routeWithFallback } from './route.mjs';

const result = route(message, config, ctx);
// → { domain: 'my-intranet', score: 0.92 }
// alebo { action: "ask_user", message: "...", options: [...] }

// S automatickým fallback (bez ask_user):
const { domain } = routeWithFallback(message, config, ctx);
```

## Context objekt

```javascript
const ctx = {
  role: 'parent',                    // Z auth middleware
  lastDomain: 'my-smarthome',        // Prior z notes
  requestedCapabilities: ['lights'], // Extrahované capabilities
  semantic: {                        // Semantic engine (optional)
    similarity: (msg, domainName) => 0.85
  }
};
```

## Flow

1. **RBAC pre-filter** → eligible domains (podľa roly)
2. **Signals** → keyword/regex/capability skóre pre každú doménu
3. **Semantic** → similarity (ak dostupné v ctx)
4. **Prior** → posledná použitá doména
5. **Scorer** → lineárne váhy → finálne skóre
6. **Disambig** → ak delta < margin → ask_user
7. **Fallback** → 'general' ak žiadna doména nemá skóre

## Config príklad

```yaml
auth:
  policies:
    domains:
      my-smarthome:
        allow_roles: ["admin","parent"]
        deny_roles: ["kid"]
  enforcement: "pre_filter"

domains_router:
  router:
    scoring:
      weights:
        semantic_sim: 0.50
        keyword_bm25: 0.15
        prior_last_domain: 0.15
        capability_match: 0.20
      margin_delta: 0.06

  disambiguation:
    enabled: true
    ask_if_margin_below: 0.06

  fallback_domain: "general"

domains:
  - name: "my-smarthome"
    signals:
      keywords:
        positive: ["svetlo", "roleta"]
        negative: ["wifi", "dhcp"]
      regex:
        - "(zapni|vypni)\\s+(svetlo)"
      capabilities:
        allow: ["lights", "scenes"]
```

## Testovanie

```javascript
// Test routing
import { route } from './route.mjs';

const config = loadConfig();
const ctx = { role: 'parent', lastDomain: 'my-smarthome' };
const result = route('zapni svetlo v obývačke', config, ctx);

console.log(result);
// { domain: 'my-smarthome', score: 0.92, reason: 'scored' }
```

## Notes

- **ESM only** (`.mjs`)
- **Žiadne sieťové volania** - semantic similarity ber z `ctx.semantic.similarity()`
- **Deterministické** - rovnaký vstup = rovnaký výstup
- **Privacy** - hashing terms v feedback log (implementované vo vyššej vrstve)
