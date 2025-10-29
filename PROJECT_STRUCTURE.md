# Štruktúra projektu Assistant Gateway

## Hlavné súbory

### Konfigurácia
- `config/assistant.yaml` - hlavná konfigurácia systému (adapters, profiles, ACL, routing)
- `config/users.yaml` - užívatelia, IP mapovanie, role (RBAC)
- `compose.yaml` - Docker compose konfigurácia
- `Dockerfile` - Docker image pre produkciu
- `package.json` - Node.js závislosti

### Server
- `src/server.mjs` - hlavný Express server (OpenAI integrácia, Web UI)

### Core systém
- `src/core/loader.mjs` - načítavanie konfigurácie
- `src/core/exec/dispatcher.mjs` - orchestrácia tool calls, registrácia pluginov
- `src/core/router/planner.mjs` - capability-based routing engine (Intent→Capability→ACL→Scoring→Selection)
- `src/core/router/profile-resolver.mjs` - profile stack resolution s automatic inference
- `src/core/prompt/prompt-builder.mjs` - zostavenie promptov pre OpenAI s memory fragments
- `src/core/embedding/embedding-service.mjs` - lokálne embeddings (all-MiniLM-L6-v2)
- `src/core/vector/vector-store.mjs` - vector database store pre semantic search
- `src/core/memory/` - conversational memory systém:
  - `memory-store.mjs` - storage wrapper (8 funkcií)
  - `memory-summarizer.mjs` - LLM-based summarization
- `src/core/auth/load-users-config.mjs` - external users config loader
- `src/router/rbac.mjs` - capability-based ACL enforcement

### Plugin adaptéry (Generic)
- `src/plugins/openhab/openhab-adapter.mjs` - OpenHAB REST API wrapper
- `src/plugins/openwrt/openwrt-adapter.mjs` - OpenWrt SSH/API wrapper (base)
- `src/plugins/notes/notes-adapter.mjs` - SQLite notes databáza s vector search

### Instance-specific adaptéry
- `src/instances/kidsweb/kidsweb-adapter.mjs` - Extends openwrt-adapter (kids controls)

### CLI nástroje
- `src/cli/ask.mjs` - CLI rozhranie pre dotazy (alternatíva k Web UI)
- `src/cli/build-index.mjs` - prebuildovanie semantic indexov
- `src/cli/show-all-notes.mjs` - zobrazenie všetkých poznámok

### Utility
- `src/utils/env.mjs` - načítavanie .env premenných
- `src/utils/logger.mjs` - logovanie
- `src/utils/validate.mjs` - validácia konfigurácie

## Prompts (AI Instructions)

### Doménové inštrukcie
- `prompts/domains/my-smarthome.md` - Smart Home (domov + chata)
- `prompts/domains/my-intranet.md` - Intranet (detský + štandardný web)
- `prompts/system_prompt.md` - globálny systémový prompt

### Instance inštrukcie
- `prompts/instances/kidsweb.md` - Kidsweb router (detský web)
- `prompts/instances/standardweb.md` - Štandardný web router
- `prompts/instances/oh_home.md` - OpenHAB domov
- `prompts/instances/oh_cabin.md` - OpenHAB chata
- `prompts/instances/global_notes.md` - Notes databáza

### Plugin dokumentácia
- `prompts/plugins/openhab.md` - Generic OpenHAB plugin docs
- `prompts/plugins/openwrt.md` - Generic OpenWrt plugin docs
- `prompts/plugins/notes.md` - Notes plugin docs

## Konfigurácie (Technical Settings)

### Hlavná konfigurácia
```
config/
  assistant.yaml      # Domény, routing, adapters, ACL, global settings
  users.yaml          # User identification, IP mappings, roles (RBAC)
  USERS_CONFIG.md     # User config documentation
  README_USERS.md     # Quick reference for users.yaml
  instances/          # Per-instance configs
    kidsweb.yaml      # Kidsweb router config
    standardweb.yaml  # Standard router config
    oh_home.yaml      # OpenHAB home config
    oh_cabin.yaml     # OpenHAB cabin config
    global_notes.yaml # Notes database config
```

### Konfiguračné súbory obsahujú:
- `driver:` - Ktorý adapter použiť (napr. `kidsweb`, `openwrt`, `openhab`, `notes`)
- `connection:` - SSH/HTTP/DB connection settings
- `ops:` - Whitelist povolených operácií (get/set)
- `semantic:` - Semantic search konfigurácia
- `lexicon:` - Cesta k slovníku (pre mapovanie názvov)

## Data & Secrets (Runtime & Credentials)

### Data
```
data/
  instances/
    notes.db          # SQLite notes database
    vectors.db        # Vector embeddings database
  server.log          # Server runtime log
```

### Secrets
```
secrets/
  instances/
    kidsweb_ssh_key       # SSH private key pre kidsweb
    standardweb_ssh_key   # SSH private key pre standardweb
```

### Ignorované súbory (.gitignore)
- `data/` - Runtime data (SQLite, logs)
- `secrets/` - SSH keys, credentials
- `models/` - Auto-downloaded ML models (~50MB)
- `vecdb/` - Obsolete vector DB cache

## Web UI

```
public/
  index.html          # Hlavná stránka
  app.js              # Web UI logika
  boot.js             # Inicializácia
  sw.js               # Service worker (PWA)
  manifest.webmanifest # PWA manifest
```

## Modely

```
models/
  all-MiniLM-L6-v2/   # Lokálny embedding model
    model.json
    onnx/
```

## Testovanie

- `test-new-architecture.mjs` - hlavný test finálnej architektúry

## Dokumentácia

- `README.md` - hlavná dokumentácia projektu
- `ARCHITECTURE.md` - dokumentácia capability-based architektúry
- `PROJECT_STRUCTURE.md` - tento súbor - prehľad štruktúry projektu
- `CHANGELOG.md` - história zmien projektu
- `docs/` - podrobná dokumentácia:
  - `PROFILES.md` - profiles & capability-based routing guide
  - `PROFILES_DESIGN.md` - design specification
  - `MEMORY_QUICKSTART.md` - memory system quick start
  - `MEMORY_TESTING.md` - memory testing guide
  - `CONFIG_SCHEMA.md` - configuration schemas
  - `MULTI_USER_SCENARIOS.md` - multi-user scenarios

## Skripty

```
scripts/
  run.mjs             # Helper pre spustenie servera
  check-deps.mjs      # Kontrola závislostí
```

## Secrets

```
secrets/              # .env súbory (nie sú v gite)
  .env                # Environment premenné (tokeny, API keys)
```

## Architektúra

### Plugin vs Adapter vs Profile
- **Plugin** = Technológia/komunikačný adaptér (openhab, openwrt, notes)
- **Adapter** = Konkrétna konfigurácia pluginu s capabilities a tags (oh_home, oh_cabin, kidsweb, standardweb)
- **Profile** = Užívateľský kontext s prompt fragments a prefer_tags (smarthome, intranet, global)
- **Capability** = Čo adaptér vie robiť (lights.set, wifi.password.set, note.get)

### Príklady
- **smarthome** (profile) = oh_home + oh_cabin (prefer_tags: [smarthome, home, cabin])
- **intranet** (profile) = kidsweb + standardweb (prefer_tags: [intranet, router])
- **global** (profile) = global_notes (prefer_tags: [notes, global, memory])

### Global Notes & Memory
- `global_notes` je systémová služba dostupná vo všetkých profiloch
- Poskytuje capabilities: note.get, note.set, notes.search, notes.semantic_search
- Memory systém ukladá konverzačné eventy s auto-summarization po 50 eventoch
- Memory fragment sa automaticky pridáva do LLM promptov (summary + recent + semantic matches)

### Capability-Based Routing
1. **Planner** - Intent→Capability→ACL→Scoring→Selection
   - LLM intent detection + keyword matching → capability (napr. lights.set)
   - Find adapters s danou capability
   - ACL filter (role-based permissions s wildcards)
   - Profile resolution s automatic inference (ak unclear)
   - Scoring: semantic (0.5) + keyword (0.2) + tags (0.15) + lexicon (0.15)
   - Selection: auto-execute (confidence ≥ 0.72, delta ≥ 0.10) alebo disambiguate
2. **Profile Inference** - Automatická detekcia profilu z kandidátov
   - Spúšťa sa ak confidence < 0.5 alebo source in ['last', 'default']
   - Tag overlap scoring: počet matching tagov medzi kandidátmi a profilmi
   - Tie-breakers: +1 pre default_adapter, +0.1 pre lastProfileId
3. **Dispatcher** - Vykoná tool call na vybranom adaptéri s telemetriou

### Token management
Každá inštancia má vlastné tokeny v svojom `config.yaml`:
- `oh_home` → `${OPENHAB_HOME_TOKEN}`
- `oh_cabin` → `${OPENHAB_CABIN_TOKEN}`
- `kidsweb` → `${OPENWRT_KIDSWEB_TOKEN}`
- `standardweb` → `${OPENWRT_STANDARDWEB_TOKEN}`
