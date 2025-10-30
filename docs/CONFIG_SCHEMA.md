# Configuration Schema Documentation

## Overview

Tento dokument popisuje **JSON schémy** a **konfiguračné sekcie** pre **capability-based routing architektúru**.

Všetky JSON schémy sa nachádzajú v `config/schema/` a slúžia na validáciu konfigurácie.

## JSON Schemas Prehľad

| Schema | Súbor | Účel |
|--------|-------|------|
| **Capability** | [`capability.schema.json`](../config/schema/capability.schema.json) | Definuje capability (ID, keywords, parameters) |
| **Adapter** | [`adapter.schema.json`](../config/schema/adapter.schema.json) | Konfigurácia adaptéra (type, path, tags, capabilities) |
| **Profile** | [`profile.schema.json`](../config/schema/profile.schema.json) | Konfigurácia profilu (name, prefer_tags, prompt_fragments, fallback) |
| **Assistant** | [`assistant.schema.json`](../config/schema/assistant.schema.json) | Hlavný config schema (adapters, profiles, acl, planner) |

## Použitie JSON Schemas

### Validácia config/assistant.yaml

```bash
# Pomocou JSON Schema validator (napr. ajv-cli)
npm install -g ajv-cli

# Validácia
ajv validate -s config/schema/assistant.schema.json -d config/assistant.yaml
```

### Programaticky (Node.js)

```javascript
import Ajv from 'ajv';
import assistantSchema from './config/schema/assistant.schema.json' assert { type: 'json' };
import config from './config/assistant.yaml';

const ajv = new Ajv();
const validate = ajv.compile(assistantSchema);
const valid = validate(config);

if (!valid) {
  console.error('Config validation errors:', validate.errors);
}
```

---

## JSON Schemas

### 1. Capability Schema (`config/schema/capability.schema.json`)

Definuje schopnosť (capability) adaptéra.

**Properties:**
- `id` (string, required) - Unique ID vo formáte `category.action` (napr. `lights.control`)
- `name` (string) - Human-readable názov
- `description` (string) - Popis schopnosti
- `keywords` (array of strings) - Kľúčové slová pre detekciu (slovenčina)
- `examples` (array of strings) - Príklady user inputov
- `parameters` (object) - JSON schema parametrov

**Príklad:**
```json
{
  "id": "lights.control",
  "name": "Ovládanie svetiel",
  "description": "Zapínanie, vypínanie a stmievanie svetiel",
  "keywords": ["svetlo", "svetlá", "žiarovka", "lampa", "osvetlenie"],
  "examples": [
    "zapni svetlo v obývačke",
    "vypni všetky svetlá",
    "stmiev svetlo na 50%"
  ],
  "parameters": {
    "type": "object",
    "properties": {
      "action": { "enum": ["on", "off", "dim"] },
      "room": { "type": "string" },
      "brightness": { "type": "number", "minimum": 0, "maximum": 100 }
    }
  }
}
```

### 2. Adapter Schema (`config/schema/adapter.schema.json`)

Definuje konfiguráciu adaptéra (inštancie pluginu).

**Properties:**
- `id` (string, required) - Unique adapter ID (napr. `oh_home`)
- `type` (string, required) - Plugin type (napr. `openhab`, `openwrt`, `notes`)
- `path` (string, required) - Absolútna alebo relatívna cesta k instance folder
- `enabled` (boolean) - Default: true
- `tags` (array of strings) - Tagy pre scoring (napr. `["home", "indoor"]`)
- `capabilities` (array of strings) - Zoznam capability IDs
- `config` (object) - Plugin-specific config (SSH, API keys, atď.)

**Príklad:**
```json
{
  "id": "oh_home",
  "type": "openhab",
  "path": "./instances/openhab/oh_home",
  "enabled": true,
  "tags": ["home", "indoor", "automation"],
  "capabilities": [
    "lights.control",
    "blinds.control",
    "scenes.activate",
    "heating.control"
  ],
  "config": {
    "base_url": "http://192.168.1.100:8080",
    "token": "${OPENHAB_HOME_TOKEN}"
  }
}
```

### 3. Profile Schema (`config/schema/profile.schema.json`)

Definuje profil (kontextové inštrukcie).

**Properties:**
- `name` (string, required) - Názov profilu
- `instructions_file` (string, required) - Cesta k prompt súboru (napr. `prompts/profiles/smarthome.md`)
- `keywords` (array of strings) - Kľúčové slová pre profile selection
- `lexicon` (object) - Mapovanie termínov → entity IDs
- `fallback_to` (string) - Fallback profile ak tento zlyhá

**Príklad:**
```json
{
  "name": "Smart Home Assistant",
  "instructions_file": "prompts/profiles/smarthome.md",
  "keywords": [
    "svetlo", "svetlá", "žiarovka", "lampa",
    "roleta", "žalúzia", "záves",
    "scéna", "mood", "nálada",
    "kúrenie", "teplota", "termostat"
  ],
  "lexicon": {
    "obývačka": "livingroom_temp",
    "spálňa": "bedroom_temp",
    "kuchyňa": "kitchen_light"
  },
  "fallback_to": "global"
}
```

### 4. Assistant Schema (`config/schema/assistant.schema.json`)

Hlavná schéma pre `config/assistant.yaml`.

**Sections:**

#### `tts` (string | object)
Text-to-Speech audio hinting konfigurácia.

**Hodnota:**
- **String (odporúčaný):** Cesta k externému YAML súboru s TTS konfiguráciou
- **Object:** Priama TTS konfigurácia (deprecated, použite externý súbor)

**Príklad (odporúčaný spôsob):**
```yaml
tts: "config/tts.yaml"
```

**Obsah `config/tts.yaml`:**
```yaml
ip_mode: "last"   # "last" | "full" | "mute"
mac_mode: "mute"  # "mute" | "hint"
ssml: false       # SSML značky (pokročilé TTS enginy)
replacements:     # Vlastné výslovnosti (pattern → pronunciation)
  OpenWrt: "openvert"
  WiFi: "vífaj"
```

**Properties:**
- `ip_mode` (string) - Režim čítania IP adries
  - `"last"` - Číta iba posledný oktet (napr. "koncovka 188")
  - `"full"` - Číta celú IP adresu
  - `"mute"` - Nahradí textom "IP adresa"
- `mac_mode` (string) - Režim čítania MAC adries
  - `"mute"` - Úplne odstráni MAC adresy z TTS výstupu (default)
  - `"hint"` - Číta iba posledné 2 bajty
- `ssml` (boolean) - Použiť SSML značky (pre pokročilé TTS enginy)
- `replacements` (object) - Custom text replacements (pattern → pronunciation)
  - Case-insensitive matching
  - Word boundary matching
  - Custom replacements override defaults

**Implementácia:**
- Server automaticky detekuje technický obsah (IP, MAC adresy)
- Aplikuje transformácie cez `src/core/tts/audioHints.mjs`
- Vracia 2 polia: `reply` (originál) a `tts` (optimalizovaný)
- Odstráňuje Markdown formátovanie (`**bold**`, `[links]()`, atď.)
- Upravuje technické skratky (WiFi → vaj-faj, SSID → es-es-ai-dé)

#### `adapters` (array)
Zoznam všetkých adapterov v systéme. Každý musí byť validný podľa `adapter.schema.json`.

#### `profiles` (object)
Mapovanie profile_id → profile config. Každý musí byť validný podľa `profile.schema.json`.

#### `acl` (object)
Access Control List konfigurácia.

**Properties:**
- `acl.roles` (object) - Role definitions
  - `admin`, `parent`, `kid`, `guest`
  - Každá rola má `allow` a `deny` arrays s capability patterns

**Príklad:**
```yaml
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
```

**Wildcard patterns:**
- `*` - všetky capabilities
- `lights.*` - všetky capabilities začínajúce `lights.`
- `*.control` - všetky capabilities končiace `.control`

#### `planner` (object)
Scoring a threshold konfigurácia.

**Properties:**
- `planner.scoring.weights` (object)
  - `semantic_sim` (0-1) - Váha semantic similarity
  - `keyword_bm25` (0-1) - Váha keyword matching
  - `tags_match` (0-1) - Váha tag overlap
  - `lexicon_boost` (0-1) - Váha lexicon entity matching
  - **Súčet = 1.0**

- `planner.scoring.thresholds` (object)
  - `auto_execute_confidence` (0-1) - Minimálna confidence pre auto-execute (default: 0.72)
  - `auto_execute_delta` (0-1) - Minimálny rozdiel medzi top-2 (default: 0.10)

**Príklad:**
```yaml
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

#### `_legacy` (object)
Backward compatibility mappings.

**Properties:**
- `domain_to_profile` (object) - Mapovanie starých domén na nové profily

**Príklad:**
```yaml
_legacy:
  domain_to_profile:
    my-smarthome: smarthome
    my-intranet: intranet
    general: global
```

## Config File Structure

### Main Config (`config/assistant.yaml`)

```yaml
# Server config (unchanged)
server:
  port: 3456
  host: "0.0.0.0"

# OpenAI config (unchanged)
openai:
  model: "gpt-4o-mini"
  temperature: 0.2

# === NEW ARCHITECTURE ===

# Legacy mappings (backward compat)
_legacy:
  domain_to_profile:
    my-smarthome: smarthome
    my-intranet: intranet
    general: global

# Adapters with capabilities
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
      - presence.detect
      - switch.control
      - camera.snapshot
      - item.query

  - id: oh_cabin
    type: openhab
    path: ./instances/openhab/oh_cabin
    tags: [cabin, vacation, outdoor]
    capabilities:
      - lights.control
      - blinds.control
      - scenes.activate
      - heating.control

  - id: kidsweb
    type: openwrt
    path: ./instances/openwrt/kidsweb
    tags: [kids, parental-control, router]
    capabilities:
      - wifi.password_change
      - firewall.rule
      - device.block
      - quota.manage
      - wan.status
      - dhcp.manage
      - vpn.status

  - id: standardweb
    type: openwrt
    path: ./instances/openwrt/standardweb
    tags: [standard, router, network]
    capabilities:
      - wifi.password_change
      - firewall.rule
      - device.block
      - quota.manage
      - wan.status
      - dhcp.manage
      - vpn.status

  - id: global_notes
    type: notes
    path: ./instances/notes/global_notes
    tags: [notes, memory, knowledge]
    capabilities:
      - note.create
      - note.search
      - note.semantic_search
      - note.delete
      - note.list
      - note.update
      - note.reindex

# Profiles (namiesto domains)
profiles:
  smarthome:
    name: "Smart Home Assistant"
    instructions_file: prompts/profiles/smarthome.md
    keywords:
      - svetlo
      - svetlá
      - žiarovka
      - lampa
      - roleta
      - žalúzia
      - scéna
      - kúrenie
      - teplota
      - termostat
    lexicon:
      obývačka: livingroom_temp
      spálňa: bedroom_temp
      kuchyňa: kitchen_light
    fallback_to: global

  intranet:
    name: "Network Assistant"
    instructions_file: prompts/profiles/intranet.md
    keywords:
      - wifi
      - ssid
      - heslo
      - firewall
      - port
      - kvóta
      - blokovať
      - zariadenie
      - internet
    lexicon:
      david: device_007n7
      deti: kidsweb_devices
    fallback_to: global

  global:
    name: "General Assistant"
    instructions_file: prompts/profiles/global.md
    keywords:
      - poznámka
      - zapamätaj
      - hľadaj
      - zoznam
    fallback_to: null

# ACL roles
acl:
  roles:
    admin:
      allow: ['*']

    parent:
      allow: ['*']
      deny:
        - system.restart
        - firmware.upgrade

    kid:
      allow:
        - lights.control
        - blinds.control
        - scenes.activate
        - note.search
        - note.semantic_search
        - item.query
      deny:
        - wifi.*
        - firewall.*
        - device.block
        - quota.*
        - note.delete
        - note.reindex

    guest:
      allow:
        - note.search
        - note.semantic_search
        - item.query

# Planner config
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

  fallback_profile: global
```

### Instance Config Example (`config/instances/oh_home.yaml`)

```yaml
id: oh_home
type: openhab
enabled: true

# OpenHAB specific config
base_url: "http://192.168.1.100:8080"
token: "${OPENHAB_HOME_TOKEN}"

# Rooms and items
rooms:
  - id: livingroom
    name: "Obývačka"
    items:
      - id: livingroom_light
        type: light
        label: "Svetlo v obývačke"
      - id: livingroom_temp
        type: temperature
        label: "Teplota v obývačke"

  - id: bedroom
    name: "Spálňa"
    items:
      - id: bedroom_light
        type: light
      - id: bedroom_blinds
        type: blinds

# Scenes
scenes:
  - id: movie
    name: "Film"
    actions:
      - item: livingroom_light
        state: 30
      - item: bedroom_light
        state: 0
```

## Validation

### Validácia schém

Použite JSON schema validátor na overenie konfigurácie:

```javascript
import Ajv from 'ajv';
import fs from 'node:fs';
import YAML from 'yaml';

const ajv = new Ajv();

// Load schemas
const adapterSchema = JSON.parse(fs.readFileSync('config/schema/adapter.schema.json', 'utf8'));
const profileSchema = JSON.parse(fs.readFileSync('config/schema/profile.schema.json', 'utf8'));

// Load config
const cfg = YAML.parse(fs.readFileSync('config/assistant.yaml', 'utf8'));

// Validate adapters
for (const adapter of cfg.adapters || []) {
  const valid = ajv.validate(adapterSchema, adapter);
  if (!valid) {
    console.error(`Adapter ${adapter.id} validation failed:`, ajv.errors);
  }
}

// Validate profiles
for (const [profileId, profile] of Object.entries(cfg.profiles || {})) {
  const valid = ajv.validate(profileSchema, profile);
  if (!valid) {
    console.error(`Profile ${profileId} validation failed:`, ajv.errors);
  }
}
```

## Migration from Old Architecture

### Domain → Profile mapping

| Old Domain      | New Profile | Notes                          |
|-----------------|-------------|--------------------------------|
| `my-smarthome`  | `smarthome` | Zachované keywords a lexicon   |
| `my-intranet`   | `intranet`  | Zachované keywords a lexicon   |
| `general`       | `global`    | Univerzálny fallback profil    |

### Config changes

1. **Domains** → **Profiles**: Presunúť `domains` sekciu do `profiles`
2. **Instances** → **Adapters**: Presunúť `instances` do `adapters` + pridať `capabilities` a `tags`
3. **Add ACL**: Vytvoriť `acl.roles` sekciu
4. **Add Planner**: Vytvoriť `planner` sekciu s weights a thresholds
5. **Add _legacy**: Vytvoriť `_legacy.domain_to_profile` mappings

### Prompt files

```bash
# Copy domain prompts to profiles
cp prompts/domains/my-smarthome.md prompts/profiles/smarthome.md
cp prompts/domains/my-intranet.md prompts/profiles/intranet.md
cp prompts/domains/general.md prompts/profiles/global.md
```

## Best Practices

### Capability IDs

✅ **DO:**
- Používaj `category.action` formát (napr. `lights.control`)
- Buď konzistentný v názvosloví
- Pridávaj dokumentáciu a príklady

❌ **DON'T:**
- Nepoužívaj zložité hierarchie (`lights.living.room.control`)
- Nezabudni na keywords (potrebné pre Intent Detection)

### ACL Patterns

✅ **DO:**
- Používaj deny-first prístup (bezpečnejšie)
- Wildcards pre skupiny capabilities (`lights.*`)
- Minimálne permissions pre `guest` a `kid` roles

❌ **DON'T:**
- Nepriznávaj `*` (všetko) pre nižšie role
- Nezabudni na explicitné `deny` pre kritické capabilities

### Scoring Weights

✅ **DO:**
- Súčet weights = 1.0
- Testuj threshold values s reálnymi príkladmi
- Semantic sim najvyššia váha (0.4-0.6)

❌ **DON'T:**
- Neprekračuj 1.0 v súčte
- Nenastavuj threshold príliš nízko (< 0.6)
- Delta threshold minimálne 0.08

## Troubleshooting

### Planner vždy vracia `no_capability`

- Over že adapter má správne `capabilities` v config
- Over že capability ID je v `BASE_CAPABILITIES` adaptéra
- Skontroluj keywords v capability definícii

### Planner vždy vracia `forbidden`

- Over ACL role v config (`acl.roles[role].allow`)
- Skontroluj deny patterns (majú prednosť)
- Log user role z `resolveUserRole()`

### Planner vždy vracia `disambiguate`

- Znížiť `auto_execute_delta` threshold (default: 0.10)
- Pridať viac tags pre rozlíšenie adaptérov
- Zlepšiť lexicon mapovanie

### Prompt builder nenachádza súbory

- Over `instructions_file` cesta v profile config
- Skontroluj že `prompts/profiles/*.md` existujú
- Skúsiť absolútne cesty namiesto relatívnych

## See Also

- [ARCHITECTURE.md](../ARCHITECTURE.md) - Kompletná architektúra systému
- [PROFILES.md](PROFILES.md) - Design specification pre capability-based routing
- [PROJECT_STRUCTURE.md](../PROJECT_STRUCTURE.md) - Súborová štruktúra projektu
