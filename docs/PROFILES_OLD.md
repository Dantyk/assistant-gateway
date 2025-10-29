# Profiles Guide# Profiles & Capability-Based Routing



Táto príručka vysvetľuje, ako definovať a používať **profiles** v novej capability-based architektúre.> **Status:** Design Specification v1.0  

> **Date:** 2025-10-26  

> **Design spec:** Pozri [PROFILES_DESIGN.md](PROFILES_DESIGN.md) pre detailný design document.> **Author:** System Architecture



## Čo je Profile?## Table of Contents



**Profile** je užívateľský kontext, ktorý nahradil staré "domény". Profile určuje:1. [Overview](#overview)

2. [Problem Statement](#problem-statement)

- **Kontext konverzácie** - o čom sa bavíme (smarthome, intranet, systém)3. [Core Concepts](#core-concepts)

- **Dostupné adaptery** - ktoré adaptery preferovať (cez tags)4. [Profile Model](#profile-model)

- **Prompt fragments** - inštrukcie pre LLM špecifické pre kontext5. [Capability Model](#capability-model)

- **Default adapter** - predvolený adaptér ak score je podobné6. [Profile Stack](#profile-stack)

- **Fallback profile** - záložný profil (zvyčajne `global`)7. [Planner Architecture](#planner-architecture)

8. [ACL Integration](#acl-integration)

## Profile vs Doména (MIGRÁCIA)9. [API Contracts](#api-contracts)

10. [Migration Guide](#migration-guide)

### Staré (Domain-based)11. [Examples](#examples)

```yaml

domains:---

  - name: "my-smarthome"

    plugins: ["oh_home", "oh_cabin"]## Overview

```

This document specifies the **capability- and profile-based routing architecture** for the Assistant Gateway. The new architecture replaces the current domain-based routing with a more flexible, capability-oriented approach.

**Problémy:**

- ❌ Široké kategórie (celá "smarthome" vs konkrétna capability)### Goals

- ❌ Žiadne RBAC (všetci môžu všetko v doméne)

- ❌ Ťažká disambiguácia (oh_home vs oh_cabin)✅ **Capability-based routing** - Intent → Capability → Adapter selection  

✅ **Profile abstraction** - Lightweight user/context-based preferences  

### Nové (Profile-based)✅ **Profile stack** - Primary profile with global fallback  

```yaml✅ **ACL enforcement** - Capability-based access control  

profiles:✅ **Backward compatibility** - Shim layer for existing domain configs  

  - id: "smarthome"✅ **Deterministic scoring** - Tags, affinity, lexicon signals  

    name: "Smart Home Control"

    prefer_tags: ["smarthome", "home", "cabin"]---

    default_adapter: "oh_home"

    prompt_fragments:## Problem Statement

      - "prompts/profiles/smarthome.md"

    fallback_profile: "global"### Current Architecture Issues

```

**1. Domain rigidity**

**Výhody:**- Domains are tightly coupled to specific instances

- ✅ Jemná granularita (capability = lights.set, climate.get, ...)- Hard to share capabilities across domains

- ✅ RBAC (kid nemôže wifi.*, ale môže lights.get)- No fallback mechanism (e.g., notes should be available everywhere)

- ✅ Inteligentná disambiguácia (scoring + thresholds)

- ✅ Profile stack ([primary, global] pre fallback)**2. Routing complexity**

- Two-stage routing (domain → instance) is complex

## Štruktúra Profile- Semantic similarity scoring is opaque

- No clear capability model

### Minimálny profil

```yaml**3. Limited flexibility**

profiles:- Cannot easily add new capabilities

  - id: "global"- Adapters can't declare what they provide

    name: "Global Services"- No user-specific preferences

    prompt_fragments:

      - "prompts/profiles/global.md"**4. ACL coupling**

```- ACL is domain-based, not capability-based

- Cannot fine-tune permissions per capability

**Povinné polia:**

- `id` - unikátny identifikátor profilu (lowercase, bez medzier)### Proposed Solution

- `name` - ľudsky čitateľný názov

- `prompt_fragments` - pole ciest k markdown súborom s inštrukciami**Single-stage capability routing:**

```

### Kompletný profilUser Input → Planner → Capability Match → Adapter Selection → Execution

```yaml              ↓

profiles:         Profile Stack (primary + global)

  - id: "smarthome"              ↓

    name: "Smart Home Control"         ACL Filter (capability-based)

                  ↓

    # Preferované tagy adaptérov (scoring boost)         Scoring (tags, affinity, signals)

    prefer_tags: ["smarthome", "home", "cabin"]```

    

    # Default adaptér ak scoring je nerozhodný---

    default_adapter: "oh_home"

    ## Core Concepts

    # Prompt fragments (LLM inštrukcie)

    prompt_fragments:### 1. **Plugin vs Adapter** (Unchanged)

      - "prompts/profiles/smarthome.md"

      - "prompts/shared/safety.md"          # Môže byť viacero**Plugin** = Technology driver (openhab, openwrt, notes)  

    **Adapter** = Configured instance of a plugin (oh_home, kidsweb, global_notes)

    # ACL hints (voliteľné, pre dokumentáciu)

    acl_hints:```javascript

      required_capabilities:// Example adapter

        - "lights.*"{

        - "scenes.*"  id: "oh_home",           // Adapter ID

        - "climate.*"  type: "openhab",         // Plugin type

        - "blinds.*"  tags: ["home", "main"],  // NEW: Adapter tags

      capabilities: {          // NEW: Capabilities

    # Fallback profil (ak capability neexistuje)    provides: [

    fallback_profile: "global"      { id: "lights.get", examples: ["svetlo", "light"] },

```      { id: "climate.get", examples: ["teplota", "temperature"] }

    ],

**Voliteľné polia:**    disables: []           // Can disable base plugin capabilities

- `prefer_tags` - tagy adaptérov, ktoré dostanú scoring boost  }

- `default_adapter` - predvolený adaptér (ak delta < threshold)}

- `acl_hints` - dokumentačné pole pre capabilities```

- `fallback_profile` - záložný profil (default: `global`)

### 2. **Capability**

## Prompt Fragments

A capability represents a **discrete action** an adapter can perform.

### Umiestnenie

``````typescript

prompts/interface Capability {

  profiles/  id: string;              // "lights.get", "wifi.set"

    smarthome.md        # Profil-specific inštrukcie  description: string;     // Human-readable

    intranet.md  examples: string[];      // Example phrases for matching

    global.md  params?: {               // Parameter schema (optional)

  shared/               # Zdieľané fragments (voliteľné)    required: string[];

    safety.md    optional: string[];

    slovak.md  };

```  tags?: string[];         // For grouping/filtering

}

### Formát (Markdown)```

```markdown

# Smart Home Assistant**Example:**

```javascript

You are a smart home assistant helping users control their devices.{

  id: "lights.set",

## Context  description: "Turn lights on/off or adjust brightness",

- User is in smarthome profile  examples: [

- Available adapters: oh_home (main house), oh_cabin (vacation cabin)    "zapni svetlo",

- Capabilities: lights, blinds, scenes, climate, presence, switches, cameras    "vypni svetlo v obývačke",

    "stlm svetlo na 50%",

## Instructions    "turn on lights",

1. Detect which location user wants (home vs cabin)    "dim bedroom lights"

2. Use lexicon to match rooms and devices  ],

3. Prefer oh_home if location not specified  params: {

4. For temperature queries, ask which location if ambiguous    required: ["item"],

    optional: ["brightness", "color"]

## Examples  },

- "zapni svetlo v obývačke" → oh_home (default location)  tags: ["smart-home", "lighting"]

- "aká je teplota na chate" → oh_cabin (keyword: chata)}

- "aktivuj scénu dobrú noc" → oh_home (default)```

```

### 3. **Profile**

### Viacero fragments

Ak máte `prompt_fragments: [A.md, B.md, C.md]`, budú spojené v poradí:A profile is a **lightweight context** that defines:

```- Preferred adapter tags

[Obsah A.md]- Default adapter

- Prompt fragments to include

---- ACL hints (optional)



[Obsah B.md]```typescript

interface Profile {

---  id: string;                    // "smarthome", "intranet", "global"

  name: string;                  // Display name

[Obsah C.md]  prefer_tags?: string[];        // Preferred adapter tags

```  default_adapter?: string;      // Default adapter ID

  prompt_fragments: string[];    // Paths to prompt files

## Profile Stack  acl_hints?: {                  // Optional ACL hints

    required_capabilities?: string[];

Profile fungujú v **stacku** s fallbackom:    required_role?: string;

  };

```  fallback_profile?: string;     // Default: "global"

Profile Stack = [primary, global]}

``````



### Primary profile**Example:**

- Vybraný na základe **keyword matching** z user inputu```yaml

- Alebo **last_profile** (uložený z predošlej konverzácie)# Profile: smarthome

- Alebo **default** (ak žiadny match)id: smarthome

name: "Smart Home Control"

### Global profileprefer_tags: [home, cabin]

- Vždy prítomný ako **fallback**default_adapter: oh_home

- Obsahuje systémové capabilities (notes, config, ...)prompt_fragments:

- Ak primary profile nemá capability, skúsi global  - prompts/profiles/smarthome.md

acl_hints:

### Príklad resolúcie  required_capabilities: [lights.*, climate.*]

fallback_profile: global

**User input:** `"zapni svetlo v obývačke"````



1. **Keyword matching** → "svetlo" → smarthome profile### 4. **Profile Stack**

2. **Stack** → `[smarthome, global]`

3. **Prompt building:**A user's active context consists of:

   ```1. **Primary profile** - Current active profile (e.g., "smarthome")

   [prompts/profiles/smarthome.md]2. **Global profile** - Always available fallback

   ---

   [prompts/profiles/global.md]```javascript

   ```{

  primary: profileSmarthome,   // Preferred profile

**User input:** `"pridaj poznámku o Davidovi"`  global: profileGlobal        // Fallback for notes, general tasks

}

1. **Keyword matching** → "poznámku" → global profile (alebo fallback)```

2. **Stack** → `[global, global]` (ak je global primary, stack je len `[global]`)

3. **Capability** → `note.set` existuje len v global_notes adaptéri**Resolution order:**

4. **Prompt building:**1. Try primary profile adapters (filtered by prefer_tags, ACL)

   ```2. If no match, try global profile adapters

   [prompts/profiles/global.md]3. If still no match → "no capability available"

   ```

---

## Migrácia z Domén

## Profile Model

### Krok 1: Definuj profiles

### Profile Configuration

**Staré domény:**

```yamlProfiles are defined in `config.yaml`:

domains:

  - name: "my-smarthome"```yaml

    plugins: ["oh_home", "oh_cabin"]profiles:

  - name: "my-intranet"  - id: smarthome

    plugins: ["kidsweb", "standardweb"]    name: "Smart Home"

```    prefer_tags: [home, cabin]

    default_adapter: oh_home

**Nové profiles:**    prompt_fragments:

```yaml      - prompts/profiles/smarthome.md

profiles:    acl_hints:

  - id: "smarthome"      required_capabilities: [lights.*, scenes.*, climate.*]

    name: "Smart Home Control"    fallback_profile: global

    prefer_tags: ["smarthome", "home", "cabin"]

    default_adapter: "oh_home"  - id: intranet

    prompt_fragments:    name: "Network Management"

      - "prompts/profiles/smarthome.md"    prefer_tags: [router, main-network]

    fallback_profile: "global"    default_adapter: kidsweb

      prompt_fragments:

  - id: "intranet"      - prompts/profiles/intranet.md

    name: "Network & Firewall Management"    acl_hints:

    prefer_tags: ["intranet", "router", "network"]      required_capabilities: [wifi.*, dhcp.*, firewall.*]

    default_adapter: "kidsweb"    fallback_profile: global

    prompt_fragments:

      - "prompts/profiles/intranet.md"  - id: global

    fallback_profile: "global"    name: "Global Services"

      prefer_tags: [global]

  - id: "global"    prompt_fragments:

    name: "Global Services"      - prompts/profiles/global.md

    prefer_tags: ["notes", "global", "memory"]    # No fallback - global is the root

    prompt_fragments:```

      - "prompts/profiles/global.md"

```### Profile Resolution



### Krok 2: Pridaj _legacy mappings**Active profile** is resolved from:



Pre backward compatibility:1. **Explicit user selection** (stored in notes)

```yaml   ```javascript

_legacy:   await notes.note_get({ key: `profile.${actor}.active_profile` })

  domains_to_profiles:   // → "smarthome"

    my-smarthome: smarthome   ```

    my-intranet: intranet

    general: global2. **Intent detection** (keyword/semantic matching)

  profiles_to_domains:   ```javascript

    smarthome: my-smarthome   // User: "zapni svetlo"

    intranet: my-intranet   // → Keywords match "smarthome" profile

    global: general   ```

```

3. **Last used profile** (cached in notes)

### Krok 3: Migruj prompts   ```javascript

   await notes.note_get({ key: `profile.${actor}.last_profile` })

```bash   ```

# Staré domény

prompts/domains/my-smarthome.md4. **Default fallback** → `global`

prompts/domains/my-intranet.md

prompts/domains/general.md### Profile Prompt Fragments



# Nové profiles (kópia + úprava)Each profile can include multiple prompt fragments:

prompts/profiles/smarthome.md

prompts/profiles/intranet.md```markdown

prompts/profiles/global.md<!-- prompts/profiles/smarthome.md -->

```# Smart Home Profile



**Úpravy v promptoch:**You control smart home devices in two locations:

- Zmeň "doména" → "profil"- **Home** (oh_home adapter): Living room, bedroom, kitchen

- Pridaj **capability-based** jazyk (namiesto "can do X" → "has capability X.Y")- **Cabin** (oh_cabin adapter): Main room, sauna

- Odstráň zmienky o "inštanciách", používaj "adaptery"

## Available Capabilities

### Krok 4: Aktualizuj adaptery

### Lights Control

Pridaj **tags** a **capabilities**:- Get light status: `call_tool(plugin="openhab", instance="oh_home", op="hab_get_item", args={"item": "Light_LivingRoom"})`

```yaml- Set light: `call_tool(plugin="openhab", instance="oh_home", op="hab_send_command", args={"item": "Light_LivingRoom", "command": "ON"})`

adapters:

  - id: "oh_home"### Climate Control

    type: "openhab"- Get temperature: `call_tool(plugin="openhab", instance="oh_home", op="hab_get_item", args={"item": "Temperature_LivingRoom"})`

    path: "./instances/openhab/oh_home"

    tags: ["smarthome", "home", "main"]    # NOVÉ## Examples

    capabilities:                          # NOVÉ- "Aká je teplota v obývačke?" → oh_home, hab_get_item

      inherit: true- "Zapni svetlo na chate" → oh_cabin, hab_send_command

``````



## Scoring a Tags---



### Ako funguje `prefer_tags`## Capability Model



Profile má `prefer_tags: ["smarthome", "home"]`  ### Base Capabilities by Plugin

Adapter má `tags: ["smarthome", "home", "main"]`

Each plugin defines **base capabilities** it can provide:

**Scoring boost:**

```javascript#### OpenHAB Plugin

tagsScore = (matchedTags / profileTags.length)```javascript

// 2 matched tags / 2 profile tags = 1.0 (100%)export const BASE_CAPABILITIES = [

```  {

    id: "lights.get",

**Celkové skóre:**    description: "Get light status",

```    examples: ["svetlo", "žiarovka", "light", "lamp"],

score = semantic * 0.50 + keyword * 0.20 + tags * 0.15 + lexicon * 0.15    operation: "hab_get_item",

```    params: { required: ["item"] }

  },

### Príklad  {

    id: "lights.set",

**User:** `"zapni svetlo"`      description: "Control lights (on/off/dim)",

**Profile:** `smarthome` (prefer_tags: ["smarthome", "home"])    examples: ["zapni", "vypni", "stlm", "turn on", "turn off"],

    operation: "hab_send_command",

**Adapters:**    params: { required: ["item", "command"] }

- oh_home: tags=["smarthome", "home", "main"] → tags_score=1.0  },

- oh_cabin: tags=["smarthome", "cabin"] → tags_score=0.5  {

- kidsweb: tags=["intranet", "router"] → tags_score=0.0    id: "scenes.get",

    description: "Get scene status",

**Final scores:**    examples: ["scéna", "scene"],

- oh_home: 0.86 (high semantic + keyword + tags + lexicon)    operation: "hab_get_item"

- oh_cabin: 0.71 (lower tags score, no lexicon boost)  },

  {

**Selection:** oh_home (delta=0.15 > 0.10 → auto-execute)    id: "scenes.set",

    description: "Activate scene",

## Default Adapter    examples: ["aktivuj scénu", "activate scene"],

    operation: "hab_send_command"

Ak **delta < threshold** (napr. oh_home=0.75, oh_cabin=0.72, delta=0.03 < 0.10):  },

  {

1. Planner vráti `action='disambiguate'` → pýta sa užívateľa    id: "climate.get",

2. **ALEBO**: Ak profile má `default_adapter: "oh_home"` → použije default    description: "Get temperature/climate",

    examples: ["teplota", "temperature", "termostat"],

**Konfigurácia:**    operation: "hab_get_item"

```yaml  },

profiles:  {

  - id: "smarthome"    id: "climate.set",

    default_adapter: "oh_home"      # Preferuj oh_home pri ambiguous queries    description: "Set temperature/climate",

```    examples: ["nastav teplotu", "set temperature"],

    operation: "hab_send_command"

## Fallback Profile  },

  {

Ak **capability neexistuje** v primary profile:    id: "blinds.get",

    description: "Get blinds/shutters position",

**User:** `"pridaj poznámku"` (v smarthome profile)      examples: ["roleta", "žalúzia", "blinds", "shutters"],

**Capability:** `note.set`      operation: "hab_get_item"

**Adapters v smarthome:** oh_home, oh_cabin (žiadny nemá `note.set`)  },

  {

**Riešenie:**    id: "blinds.set",

1. Profile smarthome má `fallback_profile: "global"`    description: "Control blinds (up/down)",

2. Planner skúsi global profile    examples: ["zdvihni", "spusť", "open", "close"],

3. global_notes (v global profile) má `note.set`    operation: "hab_send_command"

4. **Success:** vykoná sa na global_notes adaptéri  }

];

**Bez fallback:**```

```yaml

profiles:#### OpenWrt Plugin

  - id: "smarthome"```javascript

    # No fallback_profile → error "no_capability"export const BASE_CAPABILITIES = [

```  {

    id: "wifi.get",

## Best Practices    description: "Get WiFi configuration",

    examples: ["wifi", "ssid", "heslo", "password"],

### 1. Vždy definuj `global` profil    operation: "net_get_wifi"

```yaml  },

profiles:  {

  - id: "global"    id: "wifi.set",

    name: "Global Services"    description: "Configure WiFi",

    prompt_fragments:    examples: ["zmeň heslo", "change password", "nastav wifi"],

      - "prompts/profiles/global.md"    operation: "net_set_wifi"

    # No fallback - global is root  },

```  {

    id: "dhcp.get",

### 2. Ostatné profily majú `fallback_profile: "global"`    description: "Get DHCP configuration",

```yaml    examples: ["dhcp", "ip adresy", "leases"],

profiles:    operation: "net_get_dhcp"

  - id: "smarthome"  },

    fallback_profile: "global"  {

      id: "firewall.get",

  - id: "intranet"    description: "Get firewall rules",

    fallback_profile: "global"    examples: ["firewall", "pravidlá", "rules"],

```    operation: "net_get_firewall"

  },

### 3. Používaj konzistentné tags  {

```yaml    id: "devices.list",

adapters:    description: "List connected devices",

  - id: "oh_home"    examples: ["zariadenia", "devices", "klienti"],

    tags: ["smarthome", "home", "main"]    operation: "net_list_devices"

  - id: "oh_cabin"  },

    tags: ["smarthome", "cabin"]  {

    id: "device.block",

profiles:    description: "Block/unblock device",

  - id: "smarthome"    examples: ["zablokuj", "odblokuj", "block", "unblock"],

    prefer_tags: ["smarthome"]        # Match both adapters    operation: "net_block_device"

```  },

  {

### 4. Default adapter pre hlavnú lokáciu    id: "quota.get",

```yaml    description: "Get bandwidth quota",

profiles:    examples: ["kvóta", "quota", "spotreba"],

  - id: "smarthome"    operation: "net_get_quota"

    default_adapter: "oh_home"        # Domov je default  }

```];

```

### 5. Prompt fragments - jazykovo neutrálne

```markdown#### Notes Plugin

# ✅ DOBRE```javascript

You are assisting with smart home control.export const BASE_CAPABILITIES = [

Available adapters: oh_home (main house), oh_cabin (vacation cabin).  {

    id: "note.get",

# ❌ ZLE (hardcoded lokácia)    description: "Get specific note by key",

You control lights in the main house only.    examples: ["poznámka", "note", "načítaj"],

```    operation: "note_get"

  },

### 6. ACL hints len ako dokumentácia  {

```yaml    id: "note.set",

profiles:    description: "Save/update note",

  - id: "smarthome"    examples: ["ulož", "zapamätaj", "save", "remember"],

    acl_hints:    operation: "note_set"

      required_capabilities: ["lights.*", "scenes.*"]  },

    # Toto je LEN dokumentácia, reálne ACL je v acl.roles  {

```    id: "notes.list",

    description: "List all notes",

## Debugging    examples: ["zoznam", "list", "všetky poznámky"],

    operation: "notes_list"

### Zobraziť profile stack  },

```javascript  {

const { resolveProfileStack } = await import('./src/core/router/profile-resolver.mjs');    id: "notes.search",

    description: "Search notes by prefix",

const stack = await resolveProfileStack({    examples: ["hľadaj", "search"],

  text: "zapni svetlo",    operation: "notes_search"

  user: "lubo",  },

  context: { cfg, role: 'parent' }  {

});    id: "notes.semantic_search",

    description: "Semantic search in notes",

console.log(stack);    examples: ["nájdi poznámky o", "find notes about"],

// { primary: 'smarthome', global: 'global' }    operation: "notes_semantic_search"

```  },

  {

### Testovať profile routing    id: "note.delete",

```bash    description: "Delete note",

# CLI test    examples: ["vymaž", "delete", "odstráň"],

node test/router-cli.mjs --use-planner --msg "zapni svetlo" --role parent --actor lubo    operation: "note_delete"

  }

# Output:];

# Profile stack: [smarthome, global]```

# Selected adapter: oh_home

# Capability: lights.set### Adapter Capability Customization

```

Adapters can **customize** capabilities:

### Telemetry logs

```bash```yaml

# Planner loguje každé rozhodnutie# config/instances/oh_home.yaml

grep "PLANNER_TELEMETRY" logs/app.log | jq .id: oh_home

```type: openhab

tags: [home, main]

Výstup:capabilities:

```json  # Inherit all base capabilities from openhab plugin

{  inherit: true

  "timestamp": "2025-10-26T10:30:00.123Z",  

  "actor": "lubo",  # Disable specific capabilities

  "role": "parent",  disables:

  "capabilityId": "lights.set",    - scenes.set   # No scene control at home

  "action": "execute",  

  "selectedAdapterId": "oh_home",  # Add extra capabilities (adapter-specific)

  "confidence": 0.856,  extras:

  "candidates": [    - id: camera.snapshot

    {"adapterId": "oh_home", "score": 0.856, "blocked": false},      description: "Get camera snapshot"

    {"adapterId": "oh_cabin", "score": 0.621, "blocked": false}      examples: ["kamera", "snapshot", "fotka"]

  ],      operation: "hab_get_snapshot"

  "profileStack": {"primary": "smarthome", "global": "global"},

  "duration_ms": 42# config/instances/kidsweb.yaml

}id: kidsweb

```type: openwrt

tags: [router, kids, main-network]

## Príkladycapabilities:

  inherit: true

### Profile pre DevOps context  # All base openwrt capabilities enabled

```yaml```

profiles:

  - id: "devops"### Capability Registry

    name: "DevOps Assistant"

    prefer_tags: ["docker", "kubernetes", "ci-cd"]At startup, the system builds a **capability registry**:

    default_adapter: "local_docker"

    prompt_fragments:```javascript

      - "prompts/profiles/devops.md"{

    acl_hints:  "oh_home": {

      required_capabilities:    adapterId: "oh_home",

        - "container.*"    pluginType: "openhab",

        - "deployment.*"    tags: ["home", "main"],

        - "logs.query"    capabilities: [

    fallback_profile: "global"      { id: "lights.get", operation: "hab_get_item", examples: [...] },

```      { id: "lights.set", operation: "hab_send_command", examples: [...] },

      { id: "climate.get", operation: "hab_get_item", examples: [...] },

### Profile pre Multi-tenant      // ... (scenes.set disabled)

```yaml    ]

profiles:  },

  - id: "tenant_a_smarthome"  "oh_cabin": {

    name: "Tenant A - Smart Home"    adapterId: "oh_cabin",

    prefer_tags: ["tenant-a", "smarthome"]    pluginType: "openhab",

    default_adapter: "tenant_a_oh_home"    tags: ["cabin"],

    prompt_fragments:    capabilities: [...]

      - "prompts/profiles/smarthome.md"  },

      - "prompts/tenants/tenant_a.md"  "kidsweb": {

    fallback_profile: "tenant_a_global"    adapterId: "kidsweb",

      pluginType: "openwrt",

  - id: "tenant_a_global"    tags: ["router", "kids", "main-network"],

    name: "Tenant A - Global"    capabilities: [

    prefer_tags: ["tenant-a", "global"]      { id: "wifi.get", operation: "net_get_wifi", examples: [...] },

    prompt_fragments:      { id: "device.block", operation: "net_block_device", examples: [...] },

      - "prompts/profiles/global.md"      // ...

      - "prompts/tenants/tenant_a.md"    ]

```  },

  "global_notes": {

## Referencie    adapterId: "global_notes",

    pluginType: "notes",

- [ARCHITECTURE.md](../ARCHITECTURE.md) - Celková architektúra    tags: ["global"],

- [CONFIG_SCHEMA.md](CONFIG_SCHEMA.md) - JSON schemas a validácia    capabilities: [

- [PROFILES_DESIGN.md](PROFILES_DESIGN.md) - Detailný design document      { id: "note.get", operation: "note_get", examples: [...] },

- [test/test-profile-resolver.mjs](../test/test-profile-resolver.mjs) - Unit testy      { id: "notes.list", operation: "notes_list", examples: [...] },

- [config/schema/profile.schema.json](../config/schema/profile.schema.json) - JSON schema      // ...

    ]
  }
}
```

---

## Profile Stack

### Stack Resolution

For user `lubo` with active profile `smarthome`:

```javascript
const profileStack = {
  primary: {
    id: "smarthome",
    prefer_tags: ["home", "cabin"],
    default_adapter: "oh_home",
    // ...
  },
  global: {
    id: "global",
    prefer_tags: ["global"],
    // ...
  }
};
```

### Adapter Selection Order

When matching intent → capability:

1. **Filter by ACL** (user has permission for capability?)
2. **Primary profile adapters** (match prefer_tags: ["home", "cabin"])
   - `oh_home` (tags: ["home", "main"]) ✅
   - `oh_cabin` (tags: ["cabin"]) ✅
   - `kidsweb` (tags: ["router", "kids"]) ❌ (doesn't match prefer_tags)
3. **Global profile adapters** (if primary yields no match)
   - `global_notes` (tags: ["global"]) ✅

### Example Flow

**User:** "zapamätaj si že preferujem tmavý režim"

**Step 1:** Resolve intent → capability
- Intent: Save user preference
- Best match: `note.set` capability

**Step 2:** Filter adapters
- Primary profile (`smarthome`) adapters with `note.set`: **NONE**
- Global profile adapters with `note.set`: `global_notes` ✅

**Step 3:** Execute
```javascript
call_tool(
  plugin="notes",
  instance="global_notes",
  op="note_set",
  args={
    key: "user:lubo:preferences:theme",
    value: "dark"
  }
)
```

---

## Planner Architecture

### Planner API

```javascript
/**
 * Plan execution for user input
 * @param {string} userInput - User's natural language input
 * @param {string} actor - User ID
 * @param {Object} context - Additional context (req, config, etc.)
 * @returns {Promise<PlanResult>}
 */
export async function planExecution(userInput, actor, context) {
  // 1. Resolve active profile
  const profileStack = await resolveProfileStack(actor, userInput, context);
  
  // 2. Intent → Capability matching
  const capabilityMatches = await matchCapabilities(userInput, profileStack, context);
  
  // 3. ACL filtering
  const allowedMatches = await filterByACL(capabilityMatches, actor, context);
  
  // 4. Scoring & ranking
  const scoredCandidates = await scoreCandidates(allowedMatches, profileStack, userInput);
  
  // 5. Selection logic
  return selectAdapter(scoredCandidates, context);
}
```

### Capability Matching

**Hybrid approach:**

1. **Keyword matching** (fast, deterministic)
   ```javascript
   // User: "zapni svetlo"
   // Match examples: ["zapni", "vypni"] → lights.set
   ```

2. **Semantic similarity** (embeddings, optional)
   ```javascript
   // User: "chcem aby bolo v miestnosti jasno"
   // Semantic match: lights.set (0.85 similarity)
   ```

3. **Lexicon lookup** (room names, device names)
   ```javascript
   // User: "v obývačke"
   // Lexicon match: oh_home has "obývačka" in locations
   ```

### Scoring Algorithm

For each candidate adapter:

```javascript
score = (
  semantic_similarity * 0.50 +
  keyword_match * 0.20 +
  tag_affinity * 0.15 +
  lexicon_match * 0.15
)

// Tag affinity: does adapter.tags overlap with profile.prefer_tags?
tag_affinity = |adapter.tags ∩ profile.prefer_tags| / |profile.prefer_tags|

// Lexicon match: does user input mention adapter's locations/items?
lexicon_match = mentions / total_items
```

### Selection Logic

```javascript
if (scoredCandidates.length === 0) {
  return {
    action: "no_capability",
    message: "Nemám prístup k tejto funkcii."
  };
}

if (scoredCandidates.length === 1) {
  return {
    action: "execute",
    adapter: scoredCandidates[0].adapterId,
    operation: scoredCandidates[0].operation,
    args: scoredCandidates[0].args,
    confidence: scoredCandidates[0].score
  };
}

// Multiple candidates
const top1 = scoredCandidates[0];
const top2 = scoredCandidates[1];
const delta = top1.score - top2.score;

const CONFIDENCE_THRESHOLD = 0.10; // 10% margin

if (delta >= CONFIDENCE_THRESHOLD) {
  return {
    action: "execute",
    adapter: top1.adapterId,
    operation: top1.operation,
    args: top1.args,
    confidence: top1.score
  };
} else {
  return {
    action: "disambiguate",
    message: `Môže ísť o ${top1.adapterName} alebo ${top2.adapterName}. Ktorý použiť?`,
    options: [top1, top2],
    candidates: scoredCandidates
  };
}
```

---

## ACL Integration

### Capability-Based ACL

**Instead of** domain-based ACL:
```yaml
# OLD (domain-based)
policies:
  domains:
    my-smarthome:
      allow_roles: [admin, parent]
      deny_roles: [kid, guest]
```

**Use** capability-based ACL:
```yaml
# NEW (capability-based)
acl:
  roles:
    admin:
      allow_capabilities: ["*"]  # All capabilities
    
    parent:
      allow_capabilities:
        - "lights.*"
        - "climate.*"
        - "scenes.*"
        - "wifi.*"
        - "dhcp.*"
        - "firewall.*"
        - "device.block"
        - "note.*"
      deny_capabilities: []
    
    kid:
      allow_capabilities:
        - "lights.get"    # Can check lights
        - "climate.get"   # Can check temperature
        - "note.get"      # Can read notes
        - "note.set"      # Can save notes
      deny_capabilities:
        - "wifi.*"        # Cannot change WiFi
        - "firewall.*"    # Cannot access firewall
        - "device.block"  # Cannot block devices
    
    guest:
      allow_capabilities:
        - "climate.get"
        - "note.get"
      deny_capabilities:
        - "*.set"         # Cannot modify anything
```

### ACL Filter in Planner

```javascript
async function filterByACL(capabilityMatches, actor, context) {
  const role = await resolveUserRole(actor, context);
  const acl = context.config.acl.roles[role];
  
  return capabilityMatches.filter(match => {
    const capabilityId = match.capability.id;
    
    // Check deny rules first
    if (acl.deny_capabilities.some(pattern => matchesPattern(capabilityId, pattern))) {
      return false;
    }
    
    // Check allow rules
    return acl.allow_capabilities.some(pattern => matchesPattern(capabilityId, pattern));
  });
}

function matchesPattern(capabilityId, pattern) {
  if (pattern === "*") return true;
  if (pattern.endsWith(".*")) {
    const prefix = pattern.slice(0, -2);
    return capabilityId.startsWith(prefix + ".");
  }
  return capabilityId === pattern;
}
```

---

## API Contracts

### Adapter Interface (Updated)

```javascript
// src/plugins/openhab/openhab-adapter.mjs

/**
 * Base capabilities this plugin provides
 */
export const BASE_CAPABILITIES = [
  {
    id: "lights.get",
    description: "Get light status",
    examples: ["svetlo", "light"],
    operation: "hab_get_item",
    params: { required: ["item"] }
  },
  // ... more capabilities
];

/**
 * Handle operation
 */
export async function handle({ operation, args, instanceConfig }) {
  // Existing implementation (unchanged)
}

/**
 * NEW: Get adapter capabilities (with customizations)
 */
export function getCapabilities(adapterConfig) {
  let capabilities = [...BASE_CAPABILITIES];
  
  if (adapterConfig.capabilities?.disables) {
    const disabled = new Set(adapterConfig.capabilities.disables);
    capabilities = capabilities.filter(cap => !disabled.has(cap.id));
  }
  
  if (adapterConfig.capabilities?.extras) {
    capabilities.push(...adapterConfig.capabilities.extras);
  }
  
  return capabilities;
}
```

### Planner Interface

```javascript
// src/core/router/planner.mjs

export async function planExecution(userInput, actor, context);
// → Returns: PlanResult

export async function resolveProfileStack(actor, userInput, context);
// → Returns: ProfileStack

export async function matchCapabilities(userInput, profileStack, context);
// → Returns: CapabilityMatch[]

export async function filterByACL(matches, actor, context);
// → Returns: CapabilityMatch[] (filtered)

export async function scoreCandidates(matches, profileStack, userInput);
// → Returns: ScoredCandidate[]

export async function selectAdapter(scoredCandidates, context);
// → Returns: PlanResult
```

### Profile Resolver Interface

```javascript
// src/core/router/profile-resolver.mjs

export async function resolveActiveProfile(actor, userInput, context);
// → Returns: Profile

export async function getProfileStack(primaryProfile);
// → Returns: ProfileStack { primary, global }

export async function detectProfileFromIntent(userInput, profiles);
// → Returns: Profile | null

export async function loadUserProfile(actor, notesPlugin);
// → Returns: string (profile ID) | null
```

---

## Migration Guide

### Step 1: Config Migration

**Old config:**
```yaml
domains:
  - name: my-smarthome
    instances: [oh_home, oh_cabin]

  - name: my-intranet
    instances: [kidsweb, standardweb]

instances:
  - id: oh_home
    type: openhab
    path: ./instances/openhab/oh_home
```

**New config:**
```yaml
# Backward compat shim (temporary)
_legacy:
  domains_to_profiles:
    my-smarthome: smarthome
    my-intranet: intranet

profiles:
  - id: smarthome
    name: "Smart Home"
    prefer_tags: [home, cabin]
    default_adapter: oh_home
    prompt_fragments:
      - prompts/profiles/smarthome.md
    fallback_profile: global

  - id: intranet
    name: "Network Management"
    prefer_tags: [router]
    default_adapter: kidsweb
    prompt_fragments:
      - prompts/profiles/intranet.md
    fallback_profile: global

  - id: global
    name: "Global Services"
    prefer_tags: [global]
    prompt_fragments:
      - prompts/profiles/global.md

adapters:  # Renamed from "instances"
  - id: oh_home
    type: openhab
    tags: [home, main]  # NEW
    path: ./instances/openhab/oh_home
    capabilities:       # NEW
      inherit: true
      disables: []
      extras: []

  - id: oh_cabin
    type: openhab
    tags: [cabin]
    path: ./instances/openhab/oh_cabin
    capabilities:
      inherit: true

  - id: kidsweb
    type: openwrt
    tags: [router, kids, main-network]
    path: ./instances/openwrt/kidsweb
    capabilities:
      inherit: true
```

### Step 2: Prompt Migration

**Move files:**
```bash
mv prompts/domains/my-smarthome.md prompts/profiles/smarthome.md
mv prompts/domains/my-intranet.md prompts/profiles/intranet.md
mv prompts/domains/general.md prompts/profiles/global.md
```

**Update content** to be capability-oriented (see examples above).

### Step 3: Code Migration

**Dispatcher update:**
```javascript
// OLD
const domains = await pickDomains(input, cfg, actor, notesPlugin);
const instance = await pickInstances(input, domains[0], cfg);
const result = await dispatchToolCall({ plugin, instance, op, args }, cfg);

// NEW
const plan = await planExecution(input, actor, { cfg, notesPlugin });
if (plan.action === "execute") {
  const result = await dispatchToolCall({
    plugin: plan.plugin,
    instance: plan.adapter,
    op: plan.operation,
    args: plan.args
  }, cfg);
}
```

### Step 4: Backward Compatibility Layer

**Domain router shim:**
```javascript
// src/core/router/domain-router.mjs (deprecated)

import { resolveActiveProfile } from './profile-resolver.mjs';

export async function pickDomains(input, cfg, actor, notesPlugin) {
  // Map old domain name to new profile
  const profile = await resolveActiveProfile(actor, input, { cfg, notesPlugin });
  
  // Check legacy mapping
  const legacyDomain = cfg._legacy?.profiles_to_domains?.[profile.id];
  
  return [legacyDomain || profile.id];
}
```

---

## Examples

### Example 1: Smart Home - Light Control

**User:** "zapni svetlo v obývačke"

**Planner Flow:**
1. **Profile resolution:** `smarthome` (active profile for user)
2. **Intent → Capability:** `lights.set` (keyword: "zapni svetlo")
3. **Candidate adapters:**
   - `oh_home` (tags: ["home"], has `lights.set`) ✅
   - `oh_cabin` (tags: ["cabin"], has `lights.set`) ✅
4. **Lexicon match:** "obývačka" found in `oh_home` lexicon
5. **Scoring:**
   ```
   oh_home: 0.85 (semantic: 0.4, keyword: 0.2, tag: 0.15, lexicon: 0.1)
   oh_cabin: 0.55 (semantic: 0.4, keyword: 0.2, tag: 0.15, lexicon: 0)
   ```
6. **Selection:** `oh_home` (delta = 0.30 > threshold)
7. **Execute:**
   ```javascript
   call_tool(
     plugin="openhab",
     instance="oh_home",
     op="hab_send_command",
     args={
       item: "Light_LivingRoom",
       command: "ON"
     }
   )
   ```

### Example 2: Network - Device Block

**User:** "zablokuj YouTube pre deti"

**Planner Flow:**
1. **Profile resolution:** `intranet` (keyword: "zablokuj", "deti")
2. **Intent → Capability:** `device.block`
3. **Candidate adapters:**
   - `kidsweb` (tags: ["router", "kids"], has `device.block`) ✅
   - `standardweb` (tags: ["router"], has `device.block`) ✅
4. **Tag affinity:** `kidsweb` matches "kids" preference
5. **Scoring:**
   ```
   kidsweb: 0.90 (tag affinity boost)
   standardweb: 0.60
   ```
6. **Selection:** `kidsweb`
7. **Execute:**
   ```javascript
   call_tool(
     plugin="openwrt",
     instance="kidsweb",
     op="net_block_device",
     args={
       target: "youtube.com",
       action: "block"
     }
   )
   ```

### Example 3: Global - Notes

**User:** "zoznam poznámok"

**Planner Flow:**
1. **Profile resolution:** `smarthome` (current active)
2. **Intent → Capability:** `notes.list`
3. **Candidate adapters in primary profile:** NONE (smarthome has no notes capability)
4. **Fallback to global profile:**
   - `global_notes` (tags: ["global"], has `notes.list`) ✅
5. **Execute:**
   ```javascript
   call_tool(
     plugin="notes",
     instance="global_notes",
     op="notes_list",
     args={}
   )
   ```

### Example 4: Disambiguation

**User:** "aká je teplota"

**Planner Flow:**
1. **Profile resolution:** `smarthome`
2. **Intent → Capability:** `climate.get`
3. **Candidate adapters:**
   - `oh_home` (has `climate.get`) ✅
   - `oh_cabin` (has `climate.get`) ✅
4. **Scoring:**
   ```
   oh_home: 0.65
   oh_cabin: 0.62
   ```
5. **Delta:** 0.03 < 0.10 threshold
6. **Disambiguation:**
   ```javascript
   {
     action: "disambiguate",
     message: "Myslíš doma alebo na chate?",
     options: ["oh_home", "oh_cabin"]
   }
   ```

### Example 5: ACL Deny

**User (role: kid):** "zmeň heslo na wifi"

**Planner Flow:**
1. **Profile resolution:** `intranet`
2. **Intent → Capability:** `wifi.set`
3. **Candidate adapters:** `kidsweb`, `standardweb`
4. **ACL filter:** User `kid` has `deny_capabilities: ["wifi.*"]`
5. **Result:**
   ```javascript
   {
     action: "no_capability",
     message: "Nemáš oprávnenie na túto akciu."
   }
   ```

---

## Implementation Checklist

- [ ] **Types & Interfaces** (`src/core/capabilities/types.mjs`)
- [ ] **Planner Core** (`src/core/router/planner.mjs`)
- [ ] **Profile Resolver** (`src/core/router/profile-resolver.mjs`)
- [ ] **Capability Registry** (`src/core/capabilities/registry.mjs`)
- [ ] **ACL Integration** (extend `src/router/rbac.mjs`)
- [ ] **Adapter Updates** (add `BASE_CAPABILITIES`, `getCapabilities()`)
  - [ ] openhab-adapter.mjs
  - [ ] openwrt-adapter.mjs
  - [ ] notes-adapter.mjs
- [ ] **Config Schema** (rename instances→adapters, add profiles)
- [ ] **Dispatcher Refactor** (use Planner instead of domain/instance router)
- [ ] **Prompt Builder** (use profile.prompt_fragments)
- [ ] **Migration Scripts** (config converter, prompt mover)
- [ ] **Backward Compat Layer** (domain-router shim)
- [ ] **Tests**
  - [ ] Unit tests: Planner, Profile Resolver, ACL filter
  - [ ] Integration tests: End-to-end flows
  - [ ] Backward compat tests
- [ ] **Documentation**
  - [ ] Update ARCHITECTURE.md
  - [ ] Migration guide for users
  - [ ] API documentation

---

## Open Questions

1. **Embedding model:** Continue using existing semantic similarity service or refactor?
2. **Learning:** Keep domain caching or extend to profile caching?
3. **Disambiguation UI:** Auto-select based on last choice or always ask?
4. **Capability versioning:** Support multiple versions of same capability?
5. **Dynamic capabilities:** Allow adapters to register capabilities at runtime?

---

## Approval & Next Steps

**Review this design document and provide feedback on:**

1. Profile model structure
2. Capability model granularity
3. Scoring algorithm weights
4. ACL integration approach
5. Migration strategy

**After approval, proceed with implementation in 3 phases:**

- **Phase 1:** Core types, Planner skeleton, Profile resolver
- **Phase 2:** Adapter capabilities, Config migration, Backward compat
- **Phase 3:** Dispatcher refactor, Prompt builder update, Tests

---

**End of Design Specification**
