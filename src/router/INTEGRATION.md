# Router Integrácia v Server.mjs

Nový policy-aware router (`src/router/route.mjs`) je integrovaný do hlavného servera.

## Zmeny v `src/server.mjs`

### 1. Importy

```javascript
import { route as newRoute } from './router/route.mjs';
import { embeddingService } from './core/embedding/embedding-service.mjs';
```

### 2. Context Builder pre Router

V `orchestrate()` funkcii sa vytvára kontext pre nový router:

```javascript
const ctx = {
  actor,               // z req headers/cookies
  role: 'parent',     // TODO: resolve from auth policies
  priors: {           // prior domain memory
    lastDomain: async (who) => { ... }
  },
  capabilities: {     // capability matching
    match: (domainObj, text) => { ... }
  },
  semantic: {         // embedding similarity
    similarity: async (text, domainObj) => { ... }
  }
};
```

### 3. Router Invocation

```javascript
const routerResult = await newRoute(userInput, cfg, ctx);
```

### 4. Výsledok

Router vracia:
```javascript
{
  domain: "my-smarthome",
  score: 0.285,
  reason: "scored",
  all: [...]  // všetky kandidáti so skóre
}
```

Alebo v prípade disambiguácie:
```javascript
{
  action: "ask_user",
  message: "Vyzerá, že...",
  options: ["my-smarthome", "my-intranet"],
  delta: 0.05
}
```

### 5. Fallback

- Pri chybe routera → fallback na starý `pickDomains()`
- Pri disambiguácii → auto-select prvá možnosť alebo fallback domain

## Výhody Integrácie

✅ **RBAC filtering** - domény filtrované podľa user role  
✅ **Keyword + Regex scoring** - slovenský stem matching  
✅ **Semantic similarity** - embedding model pre intent matching  
✅ **Prior domain** - learning z poslednej zvolenej domény  
✅ **Disambiguation** - automatická detekcia keď je výber neistý  
✅ **Fallback** - bezpečný fallback na starý router pri chybe  

## Test

```bash
bash test/test-server-routing.sh
```

alebo

```bash
curl -X POST http://localhost:7777/api/command \
  -H 'Content-Type: application/json' \
  -d '{"input":"zapni svetlo"}'
```

## Výsledok

```json
{
  "status": "completed",
  "reply": "Mám použiť domov alebo chatu?"
}
```

Router log:
```
🔀 [ORCHESTRATE] Using new policy-aware router...
📂 [ORCHESTRATE] Router result: {
  "domain": "my-smarthome",
  "score": 0.28497009217590635,
  "reason": "scored"
}
```

## Konfigurácia

Všetky nastavenia sú v `config/assistant.yaml`:

- `domains_router.router.scoring.weights` - váhy pre scoring
- `domains_router.semantic` - embedding model config
- `domains_router.disambiguation` - threshold a template
- `domains[].signals` - keywords, regex, capabilities

## Ďalšie Kroky

- [ ] Implementovať role resolution z auth headers
- [ ] Pridať disambiguation UI do frontendu
- [ ] Integrovať feedback logging (`var/routing_feedback.jsonl`)
- [ ] Spustiť `services/learning/feedback_collector.py` pravidelne (cron)
