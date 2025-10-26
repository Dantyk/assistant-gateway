# Assistant Gateway - Capability-Based Architecture

## Správna definícia pojmov (NOVÁ ARCHITEKTÚRA)

### Plugin (Technológia)
**Komunikačný adaptér implementujúci protokol**
- Obsahuje **komunikáciu na interfejsy** (REST API, SSH, SQL)
- Definuje **BASE_CAPABILITIES** - čo technológia vie robiť
- Príklady: `openhab`, `openwrt`, `notes`
- Nachádza sa v `src/plugins/`

### Adapter (Inštancia)
**Konkrétna konfigurácia pluginu s capabilities**
- Má **priamu konfiguráciu** (tokeny, URL, SSH keys)
- Definuje **capabilities** - čo táto inštancia poskytuje
- Pridáva **špecifické dáta**:
  - Zoznam izieb (OpenHAB)
  - Zoznam smart zariadení v izbach
  - Zoznam blokovaných IP (OpenWrt)
  - Zoznam firewall pravidiel
- Pridáva **tags** pre scoring (home, cabin, kids, main-network)
- Príklady: `oh_home`, `oh_cabin`, `kidsweb`, `standardweb`
- Nachádza sa v `instances/{plugin_type}/{adapter_id}/`
- Konfigurované v `config/assistant.yaml` → `adapters[]`

### Capability (Schopnosť)
**Čo adaptér vie urobiť**
- Formát: `{domain}.{action}` (napr. `lights.set`, `wifi.password.set`)
- Používa sa pre:
  - **Intent detection** - detekcia zámer z user inputu
  - **ACL** - kto môže použiť ktorú capability
  - **Routing** - výber správneho adaptéra
- Príklady:
  - OpenHAB: `lights.set`, `blinds.set`, `scenes.activate`, `climate.get`
  - OpenWrt: `wifi.password.set`, `firewall.port.forward`, `device.block`
  - Notes: `note.set`, `note.get`, `notes.search`, `notes.semantic_search`

### Profile (Kontext)
**Užívateľský kontext namiesto domén**
- Profile určuje **kontext konverzácie** a **dostupné adaptery**
- Obsahuje:
  - **Prompt fragments** - inštrukcie pre LLM
  - **Prefer tags** - preferované tagy adaptérov
  - **Default adapter** - predvolený adaptér
  - **Fallback profile** - záložný profil (zvyčajne `global`)
- Príklady:
  - `smarthome` → oh_home + oh_cabin (openhab adaptery)
  - `intranet` → kidsweb + standardweb (openwrt adaptery)
  - `global` → global_notes (notes adaptér, dostupný vždy)
- Nachádza sa v `config/assistant.yaml` → `profiles[]`
- Prompts v `prompts/profiles/{profile_id}.md`

### ACL (Access Control List)
**Role-based prístup ku capabilities**
- **Deny-first** logika - deny má prednosť pred allow
- **Wildcard patterns**:
  - `*` → všetky capabilities
  - `wifi.*` → všetky wifi capabilities (prefix)
  - `*.set` → všetky set capabilities (suffix)
- **Roles**: `admin`, `parent`, `kid`, `guest`
- Konfigurované v `config/assistant.yaml` → `acl.roles`

## Architektúra projektu

```
Profile: smarthome (kontext: chytrá domácnosť)
  ├─ Adapter: oh_home (plugin: openhab)
  │    ├─ Capabilities: lights.set, blinds.set, scenes.activate, climate.get, ...
  │    ├─ Tags: [smarthome, home, main]
  │    └─ Konfigurácia: domov - tokeny, URL, izby, zariadenia
  └─ Adapter: oh_cabin (plugin: openhab)
       ├─ Capabilities: lights.set, blinds.set, scenes.activate, climate.get, ...
       ├─ Tags: [smarthome, cabin]
       └─ Konfigurácia: chata - tokeny, URL, izby, zariadenia

Profile: intranet (kontext: sieť/internet)
  ├─ Adapter: kidsweb (plugin: openwrt)
  │    ├─ Capabilities: wifi.password.set, firewall.port.forward, device.block, ...
  │    ├─ Tags: [intranet, router, kids, main-network]
  │    └─ Konfigurácia: detský router - SSH, IP, blokované zariadenia, kvóty
  └─ Adapter: standardweb (plugin: openwrt)
       ├─ Capabilities: wifi.password.set, firewall.port.forward, device.block, ...
       ├─ Tags: [intranet, router, standard]
       └─ Konfigurácia: štandardný router - SSH, IP, pravidlá

Profile: global (kontext: systémové služby)
  └─ Adapter: global_notes (plugin: notes)
       ├─ Capabilities: note.set, note.get, notes.search, notes.semantic_search, ...
       ├─ Tags: [notes, global, memory]
       └─ Konfigurácia: SQLite DB, vector search, embeddings
```

## Príklad konverzácie (NOVÁ ARCHITEKTÚRA)

**User:** "zapni svetlo v obývačke"
- **Planner.detectCapability()** → `lights.set` (keyword: "zapni", "svetlo")
- **Planner.findCandidateAdapters()** → oh_home, oh_cabin (oba majú `lights.set`)
- **RBAC.isCapabilityAllowed()** → user.role='parent', `lights.set` povolené ✅
- **Planner.scoreCandidates()** → oh_home: 0.85, oh_cabin: 0.62
- **Planner.selectAdapter()** → oh_home (confidence ≥ 0.72, delta ≥ 0.10)
- **ProfileResolver.resolveProfileStack()** → primary='smarthome', global='global'
- **Dispatcher.dispatchViaPlan()** → call `hab_set_item` na `oh_home`

**User:** "aká je teplota na chate"
- **Planner.detectCapability()** → `climate.get` (keyword: "teplota")
- **Planner.findCandidateAdapters()** → oh_home, oh_cabin
- **Planner.scoreCandidates()** → oh_cabin: 0.88 (lexicon: "chata"), oh_home: 0.45
- **Planner.selectAdapter()** → oh_cabin
- **ProfileResolver** → primary='smarthome', global='global'
- **Dispatcher** → call `hab_get_item` na `oh_cabin`

**User (role=kid):** "zmeň heslo na wifi"
- **Planner.detectCapability()** → `wifi.password.set`
- **Planner.findCandidateAdapters()** → kidsweb, standardweb
- **RBAC.isCapabilityAllowed()** → user.role='kid', `wifi.*` je v deny ❌
- **Planner** → action='forbidden', reason="Nemáte oprávnenie na túto operáciu"

**User (role=parent):** "pridaj poznámku o Davidovom mobile"
- **Planner.detectCapability()** → `note.set` (keyword: "pridaj", "poznámku")
- **Planner.findCandidateAdapters()** → global_notes
- **RBAC.isCapabilityAllowed()** → user.role='parent', `note.set` povolené ✅
- **Planner.selectAdapter()** → global_notes
- **ProfileResolver** → primary='global' (fallback z last_profile alebo keyword)
- **Dispatcher** → call `notes_set` na `global_notes`

## Výhody capability-based architektúry

1. **Jemnejšia granularita** - capabilities namiesto širokých domén
2. **RBAC** - role-based prístup s wildcards (admin/parent/kid/guest)
3. **Flexibilita** - jednoduchšie pridávanie capabilities do adaptérov
4. **Disambiguácia** - inteligentné rozlišovanie podobných adaptérov
5. **Learning** - saveLastProfile() pre zlepšovanie rozhodovaní
6. **Profiles** - kontextové inštrukcie nezávislé na technológii
7. **Čistá separácia**:
   - Plugin = **JAK** (technológia, komunikačný protokol)
   - Adapter = **ČO** (konkrétne zariadenia, capability set)
   - Capability = **AKÚ AKCIU** (lights.set, wifi.password.set)
   - Profile = **V AKOM KONTEXTE** (smarthome, intranet, global)
   - ACL = **KTO** (admin, parent, kid, guest)
8. **Škálovateľnosť** - ľahko pridať nové adaptery, capabilities, profiles

## Súborová štruktúra

```
prompts/
  profiles/                  # NOVÉ: Profile-based prompts
    smarthome.md            # Inštrukcie pre smarthome profil
    intranet.md             # Inštrukcie pre intranet profil
    global.md               # Inštrukcie pre global profil (poznámky, systém)
  domains/                   # DEPRECATED: Legacy domain prompts
    my-smarthome.md         # Starý formát (backward compat)
    my-intranet.md
    general.md

instances/
  openhab/
    oh_home/                # Domov adapter
      config.yaml           # URL, token, SSH keys
      lexicon.yaml          # Miestnosti, zariadenia
      instructions.md       # Adapter-specific inštrukcie
    oh_cabin/               # Chata adapter
      config.yaml
      lexicon.yaml
      instructions.md
  openwrt/
    kidsweb/                # Detský router adapter
      config.yaml           # SSH, IP, hostname
      ssh.mjs               # SSH helper (voliteľné)
    standardweb/            # Štandardný router adapter
      config.yaml
      ssh.mjs
  notes/
    global_notes/           # Globálne poznámky adapter
      config.yaml           # SQLite path, vector search config
      notes.db              # SQLite databáza (runtime)

src/
  plugins/                  # Plugin implementations (technológie)
    openhab/
      openhab-adapter.mjs   # OpenHAB REST API komunikácia
      openhab-adapter.md    # Plugin dokumentácia
    openwrt/
      openwrt-adapter.mjs   # OpenWrt SSH/HTTP komunikácia
      openwrt-adapter.md
    notes/
      notes-adapter.mjs     # SQLite notes + vector search
      notes-adapter.md
  core/
    router/
      planner.mjs           # NOVÝ: Capability-based routing engine
      profile-resolver.mjs  # NOVÝ: Profile stack resolution
      domain-router.mjs     # DEPRECATED: Legacy shim
    exec/
      dispatcher.mjs        # Tool call execution
    prompt/
      prompt-builder.mjs    # Profile-based prompt assembly
    vector/
      vector-store.mjs      # Vector embeddings storage
    embedding/
      embedding-service.mjs # OpenAI/local embeddings
  router/
    rbac.mjs                # NOVÝ: Capability-based ACL
    route.mjs               # DEPRECATED: Legacy routing

config/
  assistant.yaml            # Hlavná konfigurácia (adapters, profiles, ACL, planner)
  schema/                   # NOVÉ: JSON validation schemas
    adapter.schema.json     # Adapter konfigurácia schema
    profile.schema.json     # Profile konfigurácia schema
    capability.schema.json  # Capability definition schema
    assistant.schema.json   # Hlavný config schema
  instances/                # Per-adapter config overrides
    kidsweb.yaml
    oh_home.yaml
    global_notes.yaml

data/
  vectors.db                # Vector embeddings (runtime)
  routing_feedback.jsonl    # Learning feedback (optional)
```

## Konfigurácia (NOVÁ ARCHITEKTÚRA)

```yaml
# config/assistant.yaml

# ============================================================================
# Backward compatibility: map old domain names to new profiles
# ============================================================================
_legacy:
  domains_to_profiles:
    my-smarthome: smarthome
    my-intranet: intranet
    general: global
  profiles_to_domains:
    smarthome: my-smarthome
    intranet: my-intranet
    global: general

# ============================================================================
# Adapters (replaces instances in new architecture)
# Each adapter provides specific capabilities
# ============================================================================
adapters:
  - id: "oh_home"
    type: "openhab"                     # Plugin typ
    path: "./instances/openhab/oh_home"
    tags: ["smarthome", "home", "main"]
    capabilities:
      inherit: true                     # Inherit all BASE_CAPABILITIES from plugin
      disables: []                      # Can disable specific capabilities
      extras: []                        # Can add adapter-specific capabilities
  
  - id: "oh_cabin"
    type: "openhab"
    path: "./instances/openhab/oh_cabin"
    tags: ["smarthome", "cabin"]
    capabilities:
      inherit: true
  
  - id: "kidsweb"
    type: "openwrt"
    path: "./instances/openwrt/kidsweb"
    tags: ["intranet", "router", "kids", "main-network"]
    capabilities:
      inherit: true
  
  - id: "standardweb"
    type: "openwrt"
    path: "./instances/openwrt/standardweb"
    tags: ["intranet", "router", "standard"]
    capabilities:
      inherit: true
  
  - id: "global_notes"
    type: "notes"
    path: "./instances/notes/global_notes"
    tags: ["notes", "global", "memory"]
    capabilities:
      inherit: true

# ============================================================================
# Profiles: user/context preferences (replaces domains)
# ============================================================================
profiles:
  - id: "smarthome"
    name: "Smart Home Control"
    prefer_tags: ["smarthome", "home", "cabin"]
    default_adapter: "oh_home"
    prompt_fragments:
      - "prompts/profiles/smarthome.md"
    acl_hints:
      required_capabilities: ["lights.*", "scenes.*", "climate.*", "blinds.*"]
    fallback_profile: "global"
  
  - id: "intranet"
    name: "Network & Firewall Management"
    prefer_tags: ["intranet", "router", "network"]
    default_adapter: "kidsweb"
    prompt_fragments:
      - "prompts/profiles/intranet.md"
    acl_hints:
      required_capabilities: ["wifi.*", "dhcp.*", "firewall.*", "device.block", "quota.*"]
    fallback_profile: "global"
  
  - id: "global"
    name: "Global Services"
    prefer_tags: ["notes", "global", "memory"]
    prompt_fragments:
      - "prompts/profiles/global.md"
    # No fallback - global is the root profile

# ============================================================================
# Capability-based ACL (replaces domain-based policies)
# ============================================================================
acl:
  roles:
    admin:
      allow_capabilities: ["*"]         # All capabilities
      deny_capabilities: []
    
    parent:
      allow_capabilities:
        - "lights.*"
        - "scenes.*"
        - "climate.*"
        - "blinds.*"
        - "wifi.*"
        - "dhcp.*"
        - "firewall.*"
        - "devices.list"
        - "device.block"
        - "quota.get"
        - "note.*"
        - "notes.list"
        - "notes.search"
        - "notes.semantic_search"
      deny_capabilities: []
    
    kid:
      allow_capabilities:
        - "lights.get"                  # Can check lights status
        - "climate.get"                 # Can check temperature
        - "note.get"                    # Can read notes
        - "note.set"                    # Can save notes
        - "notes.list"                  # Can list notes
      deny_capabilities:
        - "wifi.*"                      # Cannot change WiFi
        - "firewall.*"                  # Cannot access firewall
        - "device.block"                # Cannot block devices
        - "*.set"                       # Cannot modify most things (except note.set)
    
    guest:
      allow_capabilities:
        - "climate.get"                 # Can check temperature
        - "note.get"                    # Can read notes
        - "notes.list"                  # Can list notes
      deny_capabilities:
        - "*.set"                       # Cannot modify anything
        - "wifi.*"
        - "firewall.*"
        - "device.block"

# ============================================================================
# Planner configuration
# ============================================================================
planner:
  weights:
    semantic: 0.50                      # Semantic similarity (embeddings)
    keyword: 0.20                       # Keyword matching
    tags: 0.15                          # Tag affinity (adapter tags vs profile tags)
    lexicon: 0.15                       # Lexicon matching (room names, devices)
  
  thresholds:
    auto_execute_min: 0.72              # Min confidence to auto-execute
    delta_min: 0.10                     # Min delta between top 2 candidates
```

Pozri detaily v [docs/CONFIG_SCHEMA.md](docs/CONFIG_SCHEMA.md) a [docs/PROFILES.md](docs/PROFILES.md).

## Zhrnutie architektúry

### Staré pojmy (DEPRECATED)
❌ **Doména** = konverzačná téma (my-smarthome, my-intranet)  
❌ **Inštancia** = konkrétna konfigurácia pluginu  
❌ **Domain-based routing** = široké kategórie

### Nové pojmy (AKTUÁLNE)
✅ **Plugin** = technológia / komunikačný protokol (openhab, openwrt, notes)  
✅ **Adapter** = konkrétna konfigurácia pluginu s capabilities a tags  
✅ **Capability** = čo adaptér vie robiť (lights.set, wifi.password.set, note.get)  
✅ **Profile** = užívateľský kontext s prompt fragments (smarthome, intranet, global)  
✅ **ACL** = role-based prístup ku capabilities (admin, parent, kid, guest)  
✅ **Planner** = Intent→Capability→ACL→Scoring→Selection routing engine  
✅ **Capability-based routing** = jemná granularita, RBAC, disambiguácia

### Mapovanie
- **my-smarthome** (doména) → **smarthome** (profil) → adapters: oh_home + oh_cabin
- **my-intranet** (doména) → **intranet** (profil) → adapters: kidsweb + standardweb
- **general** (doména) → **global** (profil) → adapter: global_notes

### Workflow
1. **User input** → Planner detekuje capability (keyword matching)
2. **Find adapters** → ktoré adaptery majú túto capability
3. **ACL filter** → má user oprávnenie? (role-based s wildcards)
4. **Scoring** → hybrid scoring (semantic + keyword + tags + lexicon)
5. **Selection** → vyber najlepší alebo disambiguate
6. **Profile stack** → [primary, global] pre prompt building
7. **Dispatch** → execute tool call na vybranom adaptéri

### Backward compatibility
- `_legacy` mappings v config/assistant.yaml
- Domain-router je teraz shim volajúci Planner s deprecation warning
- Fallback na staré domain prompts ak profile prompts neexistujú
- Dual architektúra - staré aj nové fungujú paralelne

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