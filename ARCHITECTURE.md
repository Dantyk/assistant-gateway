# Finálna architektúra - Správne pochopenie

## Správna definícia pojmov

### Plugin
**Technológia / komunikačný adaptér**
- Obsahuje **komunikáciu na interfejsy**
- Príklady: `openhab`, `openwrt`, `notes`
- Nachádza sa v `src/plugins/`

### Inštancia
**Konkrétna konfigurácia pluginu**
- Má **priamu konfiguráciu** (tokeny, URL, SSH keys)
- Pridáva **špecifické veci** pre danú inštanciu:
  - Zoznam izieb
  - Zoznam smart zariadení v izbach
  - Zoznam blokovaných IP
  - Zoznam pravidiel
- Príklady: `oh_home`, `oh_cabin`, `kidsweb`, `standardweb`
- Nachádza sa v `instances/{plugin_type}/{instance_id}/`

### Doména
**Konverzačná téma spájajúca inštancie**
- Doména je **oblasť spájajúca inštancie do jednej témy**
- Jedna doména môže kombinovať **viacero inštancií** (aj rôznych pluginov)
- Príklady:
  - `my-smarthome` → kombinácia `oh_home` + `oh_cabin` (obe openhab)
  - `my-intranet` → kombinácia `kidsweb` + `standardweb` (obe openwrt)

## Architektúra projektu

```
Doména: my-smarthome (téma: chytré domácnosti)
  ├─ Inštancia: oh_home (plugin: openhab)
  │    └─ Konfigurácia: domov - zoznam izieb, zariadení, tokeny
  └─ Inštancia: oh_cabin (plugin: openhab)
       └─ Konfigurácia: chata - zoznam izieb, zariadení, tokeny

Doména: my-intranet (téma: internet/sieť)
  ├─ Inštancia: kidsweb (plugin: openwrt)
  │    └─ Konfigurácia: detský router - blokované IP, kvóty, SSH
  └─ Inštancia: standardweb (plugin: openwrt)
       └─ Konfigurácia: štandardný router - pravidlá, SSH

Systémové služby:
  └─ global_notes - dostupný pre všetky domény
```

## Príklad konverzácie

**User:** "aká je teplota v obývačke"
- **Domain Router** → `my-smarthome` (keyword: "teplota", "obývačka")
- **Instance Router** → `oh_home` (default, lebo nie je špecifikovaná chata)
- **Dispatcher** → zavolá `hab_get_item` na `oh_home` inštancii

**User:** "svetlo na chate"
- **Domain Router** → `my-smarthome` (keyword: "svetlo")
- **Instance Router** → `oh_cabin` (keyword: "chata")
- **Dispatcher** → zavolá `hab_get_item` na `oh_cabin` inštancii

**User:** "zablokuj YouTube pre deti"
- **Domain Router** → `my-intranet` (keyword: "deti", "zablokuj")
- **Instance Router** → `kidsweb` (keyword: "deti")
- **Dispatcher** → zavolá `net_block` na `kidsweb` inštancii

## Výhody tejto architektúry

1. **Logické zoskupenie** - jedna konverzačná téma môže pokrývať viacero lokácií/kontextov
2. **Flexibilita** - ľahko pridať novú inštanciu do existujúcej domény
3. **Čistá separácia**:
   - Plugin = JAK (technológia)
   - Inštancia = ČO (konkrétne zariadenia, miesta)
   - Doména = O ČOM (téma konverzácie)
4. **Škálovateľnosť** - jedna doména môže mať neobmedzený počet inštancií

## Súborová štruktúra

```
prompts/domains/
  my-smarthome.md       # Inštrukcie pre smart home doménu
  my-intranet.md        # Inštrukcie pre intranet doménu

instances/
  openhab/
    oh_home/            # Domov: config.yaml, lexicon.yaml, instructions.md
    oh_cabin/           # Chata: config.yaml, lexicon.yaml, instructions.md
  openwrt/
    kidsweb/            # Detský router: config.yaml, ssh.mjs
    standardweb/        # Štandardný router: config.yaml, ssh.mjs
  notes/
    global_notes/       # Globálne poznámky: notes.db

src/plugins/
  openhab-adapter.mjs   # OpenHAB REST API komunikácia
  openwrt-adapter.mjs   # OpenWrt SSH/API komunikácia
  notes-adapter.mjs     # SQLite notes databáza
```

## Konfigurácia

```yaml
domains:
  - name: "my-smarthome"
    plugins: ["oh_home", "oh_cabin"]    # 2 inštancie openhab pluginu

  - name: "my-intranet"
    plugins: ["kidsweb", "standardweb"] # 2 inštancie openwrt pluginu

plugins:
  - id: "oh_home"
    type: "openhab"                     # Plugin typ
    path: "./instances/openhab/oh_home"

  - id: "oh_cabin"
    type: "openhab"                     # Ten istý plugin, iná inštancia
    path: "./instances/openhab/oh_cabin"

  - id: "kidsweb"
    type: "openwrt"                     # Plugin typ
    path: "./instances/openwrt/kidsweb"

  - id: "standardweb"
    type: "openwrt"                     # Ten istý plugin, iná inštancia
    path: "./instances/openwrt/standardweb"
```

## Zhrnutie

✅ **Plugin** = technológia (openhab, openwrt, notes)
✅ **Inštancia** = konkrétna konfigurácia + špecifické dáta
✅ **Doména** = konverzačná téma kombinujúca inštancie
✅ **Jedna doména = viacero inštancií** (aj z rôznych pluginov)
✅ **my-smarthome** = oh_home + oh_cabin
✅ **my-intranet** = kidsweb + standardweb

---

## Vector Search Implementation

### Prehľad

Notes plugin podporuje **sémantické vyhľadávanie** pomocou vektorových embeddings (cosine similarity). Používa OpenAI embeddings alebo lokálne modely pre generovanie vektorov.

### Komponenty

#### 1. Vector Store (`src/core/vector/vector-store.mjs`)
- Samostatná SQLite databáza (`vectors.db`)
- Ukladá embedding vektory pre každú poznámku
- Cosine similarity search
- Automatické ukladanie/mazanie vektorov

**Schema:**
```sql
CREATE TABLE embeddings (
  key TEXT PRIMARY KEY,
  embedding BLOB NOT NULL,
  created_at INTEGER
);
```

#### 2. Embedding Service (`src/core/embedding/embedding-service.mjs`)
- **OpenAI provider**: `text-embedding-3-small` (1536 dimensions)
- **Local provider**: `@xenova/transformers` + `all-MiniLM-L6-v2` (384 dimensions)
- Automatický download a cache modelov do `models/`

#### 3. Notes Adapter Integration
- `note_set` → generuje embedding → uloží do vectors.db
- `notes_semantic_search` → query embedding → cosine similarity → výsledky
- `note_delete` → vymaže embedding
- `notes_reindex_vectors` → bulk regeneration všetkých embeddingov

### Konfigurácia

```yaml
# instances/notes/global_notes/config.yaml
semantic:
  provider: "openai"                     # "openai" alebo "local"
  embedding_model: "text-embedding-3-small"
  models_dir: "./models"                 # Pre lokálne modely
  
  vector_search:
    enabled: true                        # Povoliť vector search
    dimension: 1536                      # text-embedding-3-small = 1536
    min_score: 0.5                       # Minimálna cosine similarity
```

### Workflow

```
1. note_set("my-intranet:device_007n7", "Davidov mobil")
   → Generate embedding [0.12, -0.34, ...]
   → Store in vectors.db

2. notes_semantic_search("zariadenia patriace Davidovi")
   → Generate query embedding
   → Cosine similarity search v vectors.db
   → Return top results (score > 0.5)

3. note_delete("my-intranet:device_007n7")
   → Delete from notes.db
   → Delete from vectors.db
```

### Performance

- **Embedding generation**: ~100-300ms (OpenAI), ~500ms (local)
- **Search latency**: ~50ms (SQLite cosine similarity)
- **Reindexing**: ~730ms pre 3 poznámky (OpenAI)

### Best Practices

✅ **Semantic search** - Pre natural language queries  
✅ **Prefix search** - Pre structured key filtering (`notes_search(prefix="my-intranet:")`)  
✅ **Reindex** - Po upgrade embedding modelu alebo migrácii  
✅ **Min score** - Filter irelevantných výsledkov (default: 0.5)

### Future Improvements

- Lokálny model caching pre offline použitie
- Automatické reindexovanie pri zmene config
- Hybrid search (vector + fulltext)

---

## Capability-Based Routing (New Architecture)

### Prehľad

Nová architektúra používa **capability-based routing** namiesto domain-based routing. Hlavné zmeny:

- **Capabilities** → čo adaptér vie robiť (napr. `lights.control`, `wifi.password_change`)
- **Profiles** → kontextové inštrukcie namiesto domén (napr. `smarthome`, `intranet`, `global`)
- **ACL** → role-based prístup ku capabilities (deny-first s wildcards)
- **Planner** → Intent→Capability→ACL→Scoring→Selection flow

### Komponenty

#### 1. Planner (`src/core/router/planner.mjs`)

Hlavný routing engine vykonávajúci 5-krokový proces:

```javascript
plan({ text, user, context, cfg }) → {
  action: 'execute' | 'forbidden' | 'no_capability' | 'disambiguate',
  selectedAdapterId: 'oh_home',
  capability: { id: 'lights.control', ... },
  profileStack: { primary: 'smarthome', global: 'global' },
  score: 0.85
}
```

**Kroky:**
1. **Intent Detection** → detekcia capability z user inputu (keyword matching)
2. **Adapter Discovery** → nájdi adaptéry s danou capability
3. **ACL Filter** → filtruj podľa user role a permissions
4. **Scoring** → hybrid scoring (semantic + keyword + tags + lexicon)
5. **Selection** → vyber najlepší adaptér alebo vráť disambiguate

**Thresholds:**
- `auto_execute`: confidence ≥ 0.72 AND delta ≥ 0.10
- `disambiguate`: delta < 0.10 → pýtaj sa užívateľa

#### 2. Profile Resolver (`src/core/router/profile-resolver.mjs`)

Riadi profile stack (primary → global) s fallbackom:

```javascript
resolveProfileStack({ text, user, context, cfg }) → {
  primary: 'smarthome',  // Z last_profile alebo keyword matching
  global: 'global'       // Vždy global ako fallback
}
```

**Migrácia:**
- `loadLastProfile()` → číta `last_domain` a konvertuje na `last_profile`
- `saveLastProfile()` → ukladá voľbu pre learning

#### 3. RBAC ACL (`src/router/rbac.mjs`)

Capability-based access control s wildcards:

```javascript
isCapabilityAllowed({ user, role, capabilityId, cfg }) → boolean
```

**Wildcard patterns:**
- `*` → všetky capabilities
- `lights.*` → všetky lights capabilities (prefix)
- `*.control` → všetky control capabilities (suffix)

**Deny-first logic:**
1. Check deny patterns → okamžite zamietni
2. Check allow patterns → povolí ak match
3. Default → zamietni

#### 4. Adapters s BASE_CAPABILITIES

Každý adaptér definuje svoje schopnosti:

**OpenHAB** (8 capabilities):
```javascript
BASE_CAPABILITIES = [
  { id: 'lights.control', keywords: ['svetlo','žiarovka','lampa'] },
  { id: 'blinds.control', keywords: ['roleta','žalúzia'] },
  { id: 'scenes.activate', keywords: ['scéna','mood'] },
  { id: 'heating.control', keywords: ['kúrenie','termostat'] },
  { id: 'presence.detect', keywords: ['prítomnosť','pohyb'] },
  { id: 'switch.control', keywords: ['zásuvka','vypínač'] },
  { id: 'camera.snapshot', keywords: ['kamera','foto'] },
  { id: 'item.query', keywords: ['stav','hodnota'] }
]
```

**OpenWrt** (7 capabilities):
```javascript
BASE_CAPABILITIES = [
  { id: 'wifi.password_change', keywords: ['wifi','heslo','ssid'] },
  { id: 'firewall.rule', keywords: ['firewall','port','pravidlo'] },
  { id: 'device.block', keywords: ['blokovať','zariadenie'] },
  { id: 'quota.manage', keywords: ['kvóta','limit','data'] },
  { id: 'wan.status', keywords: ['wan','internet','pripojenie'] },
  { id: 'dhcp.manage', keywords: ['dhcp','ip','lease'] },
  { id: 'vpn.status', keywords: ['vpn','tunel'] }
]
```

**Notes** (7 capabilities):
```javascript
BASE_CAPABILITIES = [
  { id: 'note.create', keywords: ['poznámka','ulož','zapamätaj'] },
  { id: 'note.search', keywords: ['hľadaj','nájdi','vyhľadaj'] },
  { id: 'note.semantic_search', keywords: ['semantic','podobné'] },
  { id: 'note.delete', keywords: ['vymaž','zruš'] },
  { id: 'note.list', keywords: ['zoznam','všetky'] },
  { id: 'note.update', keywords: ['uprav','aktualizuj'] },
  { id: 'note.reindex', keywords: ['reindex','rebuild'] }
]
```

#### 5. Prompt Builder (`src/core/prompt/prompt-builder.mjs`)

Nové funkcie pre profile-based prompts:

```javascript
// Nová funkcia (primary → global)
buildPromptFromProfileStack(cfg, profileStack, instances)

// Helper pre planResult
getPromptForPlan(planResult, cfg)

// Deprecated
buildPromptForDomain(cfg, domainName, instances)
```

**Fallback:** Ak `prompts/profiles/X.md` neexistuje, skúsi `prompts/domains/X.md` s deprecation warning.

### Konfigurácia

```yaml
# config/assistant.yaml

# Legacy mappings (backward compat)
_legacy:
  domain_to_profile:
    my-smarthome: smarthome
    my-intranet: intranet
    general: global

# Adapters s capabilities a tags
adapters:
  - id: oh_home
    type: openhab
    path: ./instances/openhab/oh_home
    tags: [home, indoor, automation]
    capabilities:
      - lights.control
      - blinds.control
      - scenes.activate
      - heating.control

# Profiles (namiesto domains)
profiles:
  smarthome:
    name: "Smart Home Assistant"
    instructions_file: prompts/profiles/smarthome.md
    keywords: [svetlo, roleta, scéna, kúrenie, teplota]
    
  intranet:
    name: "Network Assistant"
    instructions_file: prompts/profiles/intranet.md
    keywords: [wifi, ssid, firewall, kvóta, blokovať]

# ACL roles
acl:
  roles:
    admin:
      allow: ['*']
    parent:
      allow: ['*']
      deny: ['system.restart', 'firmware.upgrade']
    kid:
      allow: ['lights.control', 'blinds.control', 'note.search']
      deny: ['wifi.*', 'firewall.*', 'device.block']
    guest:
      allow: ['note.search', 'item.query']

# Planner scoring
planner:
  scoring:
    weights:
      semantic_sim: 0.50
      keyword_bm25: 0.20
      tags_match: 0.15
      lexicon_boost: 0.15
    thresholds:
      auto_execute_confidence: 0.72
      auto_execute_delta: 0.10
```

### Workflow príklad

**User input:** `"zmeň heslo na wifi"`

```
1. Planner.detectCapability()
   → Match: "wifi", "heslo" → capability: wifi.password_change

2. Planner.discoverAdapters()
   → kidsweb (OpenWrt) má wifi.password_change
   → standardweb (OpenWrt) má wifi.password_change

3. RBAC.isCapabilityAllowed()
   → user.role = 'parent'
   → wifi.password_change nie je v deny → ALLOWED

4. Planner.scoreCandidates()
   → kidsweb: score=0.78 (tags:[kids], lexicon boost)
   → standardweb: score=0.65
   → delta = 0.13 > 0.10 → auto-execute

5. Planner.selectAdapter()
   → action: 'execute', selectedAdapterId: 'kidsweb'

6. ProfileResolver.resolveProfileStack()
   → primary: 'intranet' (keyword: wifi)
   → global: 'global'

7. Server.orchestrate()
   → buildPromptFromProfileStack(['intranet', 'global'], ['kidsweb'])
   → runOneDomain with profileStack
   → LLM with profile prompts
   → dispatchToolCall(plugin='openwrt', instance='kidsweb', op='net_set_wifi_password')
```

### Akcie Planner

**execute** → vybraný adaptér má dostatočnú confidence:
```javascript
{
  action: 'execute',
  selectedAdapterId: 'oh_home',
  capability: { id: 'lights.control' },
  profileStack: { primary: 'smarthome', global: 'global' }
}
```

**forbidden** → user nemá oprávnenie:
```javascript
{
  action: 'forbidden',
  requiredCapability: { id: 'wifi.password_change' },
  user: { id: 'kid123', role: 'kid' }
}
```

**no_capability** → žiadny adaptér nemá capability:
```javascript
{
  action: 'no_capability',
  detectedCapability: { id: 'unknown.operation' }
}
```

**disambiguate** → viacero adaptérov s podobným score:
```javascript
{
  action: 'disambiguate',
  topCandidates: [
    { adapterId: 'oh_home', score: 0.75 },
    { adapterId: 'oh_cabin', score: 0.72 }
  ]
}
```

### Backward Compatibility

- **Domain Router** → shim volajúci Planner s deprecation warning
- **buildPromptForDomain** → fallback na domain prompts s warning
- **_legacy mappings** → domain↔profile konverzia
- **Fallback flow** → ak Planner zlyhá, použije sa starý router

### Výhody

✅ **Jemnejšia granularita** → capabilities namiesto širokých domén  
✅ **RBAC** → role-based prístup s wildcards  
✅ **Flexibilita** → jednoduchšie pridávanie nových capabilities  
✅ **Disambiguácia** → inteligentné rozlišovanie podobných adaptérov  
✅ **Learning** → saveLastProfile pre zlepšovanie rozhodovaní  
✅ **Profiles** → kontextové inštrukcie nezávislé od domén

---