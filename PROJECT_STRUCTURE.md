# Štruktúra projektu Assistant Gateway

## Hlavné súbory

### Konfigurácia
- `config/assistant.yaml` - hlavná konfigurácia systému (domény, routing, pluginy)
- `compose.yaml` - Docker compose konfigurácia
- `Dockerfile` - Docker image pre produkciu
- `package.json` - Node.js závislosti

### Server
- `src/server.mjs` - hlavný Express server (OpenAI integrácia, Web UI)

### Core systém
- `src/core/loader.mjs` - načítavanie konfigurácie
- `src/core/exec/dispatcher.mjs` - orchestrácia tool calls, registrácia pluginov
- `src/core/router/domain-router.mjs` - smerovanie na domény (keyword, regex, semantic)
- `src/core/router/instance-router.mjs` - smerovanie na inštancie v rámci domény
- `src/core/prompt/prompt-builder.mjs` - zostavenie promptov pre OpenAI
- `src/core/embedding/embedding-service.mjs` - lokálne embeddings (all-MiniLM-L6-v2)
- `src/core/vector/vector-store.mjs` - vector database store pre semantic search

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
  assistant.yaml      # Domény, routing, global settings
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
- `FINAL_ARCHITECTURE.md` - dokumentácia finálnej architektúry
- `PROJECT_STRUCTURE.md` - tento súbor - prehľad štruktúry projektu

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

### Plugin vs Inštancia vs Doména
- **Plugin** = Technológia/komunikačný adaptér (openhab, openwrt, notes)
- **Inštancia** = Konkrétna konfigurácia pluginu s vlastnými dátami (oh_home, oh_cabin, kidsweb, standardweb)
- **Doména** = Konverzačná téma spájajúca viacero inštancií do jednej oblasti

### Príklady
- **my-smarthome** (doména) = oh_home + oh_cabin (obe openhab)
- **my-intranet** (doména) = kidsweb + standardweb (obe openwrt)

### Global Notes
- `global_notes` je špeciálna systémová služba
- Automaticky dostupná pre všetky domény
- Netreba ju pridávať do `domain.plugins`
- Musí byť definovaná v `plugins` sekcii (dispatcher potrebuje cestu k databáze)

### Routing
1. **Domain Router** - rozhodne ktorú doménu použiť (keyword, regex, semantic)
   - my-smarthome: svetlo, teplota, chata, domov
   - my-intranet: router, deti, internet, sieť
2. **Instance Router** - v rámci domény vyberie inštanciu
   - my-smarthome: oh_home (default) vs oh_cabin (ak "chata")
   - my-intranet: kidsweb (default) vs standardweb
3. **Dispatcher** - vykoná tool call na správnej inštancii

### Token management
Každá inštancia má vlastné tokeny v svojom `config.yaml`:
- `oh_home` → `${OPENHAB_HOME_TOKEN}`
- `oh_cabin` → `${OPENHAB_CABIN_TOKEN}`
- `kidsweb` → `${OPENWRT_KIDSWEB_TOKEN}`
- `standardweb` → `${OPENWRT_STANDARDWEB_TOKEN}`
