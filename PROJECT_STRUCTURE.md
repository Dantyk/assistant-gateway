# Štruktúra projektu Assistant Gateway

## Hlavné súbory

### Konfigurácia
- `assistant.config.yaml` - hlavná konfigurácia systému (domény, routing, pluginy)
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

### Plugin adaptéry
- `src/plugins/openhab-adapter.mjs` - OpenHAB REST API wrapper
- `src/plugins/openwrt-adapter.mjs` - OpenWrt SSH/API wrapper
- `src/plugins/notes-adapter.mjs` - SQLite notes databáza s semantic search

### CLI nástroje
- `src/cli/ask.mjs` - CLI rozhranie pre dotazy (alternatíva k Web UI)
- `src/cli/build-index.mjs` - prebuildovanie semantic indexov
- `src/cli/show-all-notes.mjs` - zobrazenie všetkých poznámok

### Utility
- `src/utils/env.mjs` - načítavanie .env premenných
- `src/utils/logger.mjs` - logovanie
- `src/utils/validate.mjs` - validácia konfigurácie

## Doménové inštrukcie

Každá doména má vlastné markdown inštrukcie:
- `prompts/domains/my-smarthome.md` - Smart Home (domov + chata)
- `prompts/domains/my-intranet.md` - Intranet (detský + štandardný web)
- `config/system_prompt.md` - globálny systémový prompt

## Plugin inštancie

### OpenHAB inštancie
```
instances/openhab/
  oh_home/              # Domov
    config.yaml         # Pripojenie, token, nastavenia
    instructions.md     # Plugin-špecifické inštrukcie
    lexicon.yaml        # Slovník items (mapovanie prirodzených názvov)
    semantic.index.sqlite # Semantic index pre tento OpenHAB
  oh_cabin/             # Chata
    config.yaml
    instructions.md
    lexicon.yaml
    semantic.index.sqlite
```

### OpenWrt inštancia
```
instances/openwrt/
  kidsweb/              # Detský router
    config.yaml         # SSH pripojenie, tokeny
    instructions.md
    ssh.mjs             # SSH helper
  standardweb/          # Štandardný router
    config.yaml
    instructions.md
    ssh.mjs
```

### Notes (globálne)
```
instances/notes/
  global_notes/         # Jediná systémová databáza poznámok
    config.yaml         # Konfigurácia notes pluginu
    notes.db            # SQLite databáza (10 záznamov)
    semantic.index.sqlite # Semantic index poznámok
```

## Konfiguračné súbory

Každá inštancia má vlastnú konfiguráciu v `instances/{plugin_type}/{instance_id}/config.yaml`
- Žiadne globálne plugin konfigurácie
- Každá inštancia = vlastné tokeny, URL, SSH keys, špecifické nastavenia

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
