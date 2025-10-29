# Profiles & Capability-Based Routing

> **Status:** Implementation Complete v1.1  
> **Date:** 2025-10-29  
> **Related:** [PROFILES_DESIGN.md](PROFILES_DESIGN.md), [ARCHITECTURE.md](../ARCHITECTURE.md)

## Table of Contents

1. [Overview](#overview)
2. [Core Concepts](#core-concepts)
3. [Profile Configuration](#profile-configuration)
4. [Profile Stack & Inference](#profile-stack--inference)
5. [Capability Model](#capability-model)
6. [Scoring & Selection](#scoring--selection)
7. [ACL Integration](#acl-integration)
8. [Examples](#examples)

---

## Overview

Táto príručka vysvetľuje **capability-based routing architektúru** s podporou automatickej **profile inference**.

### Key Features

✅ **Capability-based routing** - Intent → Capability → Adapter selection  
✅ **Profile abstraction** - Užívateľský kontext s prefer_tags  
✅ **Profile stack** - Primary profile s global fallback  
✅ **Profile inference** - Automatická detekcia profilu z kandidátov (tag overlap)  
✅ **ACL enforcement** - Role-based capability permissions  
✅ **Hybrid scoring** - Semantic + keyword + tags + lexicon (weights configurable)  
✅ **Memory integration** - Per-profile conversational memory s LLM summarization  

---

## Core Concepts

### Plugin vs Adapter vs Profile

**Plugin** = Technológia/komunikačný adaptér (openhab, openwrt, notes)  
**Adapter** = Konkrétna konfigurácia pluginu s capabilities a tags  
**Profile** = Užívateľský kontext s prompt fragments a prefer_tags  
**Capability** = Diskrétna akcia ktorú adaptér vie vykonať (lights.set, wifi.password.set)

### Architecture Flow

```
User Input
    ↓
Planner: Intent Detection (LLM + keywords) → Capability Match
    ↓
Find Candidate Adapters (má capability?)
    ↓
ACL Filter (role-based permissions)
    ↓
Profile Resolution (resolveActiveProfile → metadata)
    ↓
Profile Inference (ak unclear → inferProfileFromCandidates)
    ↓
Scoring (semantic + keyword + tags + lexicon)
    ↓
Selection (auto-execute vs disambiguate)
    ↓
Profile Stack Building [primary, global]
    ↓
Dispatcher: Execute tool call
    ↓
Memory: Save event + auto-summarize
```

---

## Profile Configuration

### Minimálny profil

```yaml
profiles:
  - id: "global"
    name: "Global Services"
    prompt_fragments:
      - "prompts/profiles/global.md"
```

**Povinné polia:**
- `id` - unikátny identifikátor (lowercase, bez medzier)
- `name` - ľudsky čitateľný názov
- `prompt_fragments` - pole ciest k markdown súborom

### Kompletný profil

```yaml
profiles:
  - id: "smarthome"
    name: "Smart Home Control"
    
    # Preferované tagy adaptérov (scoring boost)
    prefer_tags: ["smarthome", "home", "cabin"]
    
    # Default adaptér ak scoring je nerozhodný
    default_adapter: "oh_home"
    
    # Prompt fragments (LLM inštrukcie)
    prompt_fragments:
      - "prompts/profiles/smarthome.md"
      - "prompts/shared/safety.md"  # Môže byť viacero
    
    # ACL hints (voliteľné, dokumentačné)
    acl_hints:
      required_capabilities:
        - "lights.*"
        - "scenes.*"
        - "climate.*"
    
    # Fallback profil (ak capability neexistuje)
    fallback_profile: "global"
```

**Voliteľné polia:**
- `prefer_tags` - tagy adaptérov pre scoring boost
- `default_adapter` - predvolený adaptér (tie-breaker)
- `acl_hints` - dokumentačné pole
- `fallback_profile` - záložný profil (default: `global`)

### Prompt Fragments

**Umiestnenie:**
```
prompts/
  profiles/
    smarthome.md        # Profile-specific
    intranet.md
    global.md
  shared/               # Zdieľané (voliteľné)
    safety.md
    slovak.md
```

**Formát (Markdown):**
```markdown
# Smart Home Assistant

You are a smart home assistant helping users control devices.

## Context
- Available adapters: oh_home (main), oh_cabin (vacation)
- Capabilities: lights, blinds, scenes, climate

## Instructions
1. Detect location (home vs cabin)
2. Use lexicon to match rooms
3. Prefer oh_home if not specified

## Examples
- "zapni svetlo" → oh_home (default)
- "teplota na chate" → oh_cabin (keyword)
```

**Viacero fragments:**
Ak máte `prompt_fragments: [A.md, B.md, C.md]`, budú spojené:
```
[Obsah A.md]
---
[Obsah B.md]
---
[Obsah C.md]
```

---

## Profile Stack & Inference

### Profile Stack

Profile fungujú v **stacku** s fallbackom:

```javascript
ProfileStack = {
  primary: profileSmarthome,  // Aktívny profil
  global: profileGlobal       // Fallback (notes, systém)
}
```

**Primary profile:**
- Vybraný na základe **keyword matching**, **LLM intent**, alebo **last_profile**
- Alebo **inferred** z tagov kandidátov (ak unclear)

**Global profile:**
- Vždy prítomný ako **fallback**
- Obsahuje systémové capabilities (notes, config)
- Ak primary nemá capability, skúsi global

### Profile Inference (NEW v1.1)

**Kedy sa spúšťa:**
```javascript
const primaryIsUnclear = !profile 
  || profile.id === 'global' 
  || ['last', 'default'].includes(source) 
  || confidence < 0.5;
```

**Ako funguje:**
1. Build union of all candidate adapter tags
2. Score each profile by tag overlap
3. Apply tie-breakers:
   - +1 if candidate has `profile.default_adapter`
   - +0.1 if profile matches `lastProfileId`
4. Return best profile (score > 0) or null

**Príklad:**
```javascript
// User: "turn on lights" (English, no keywords)
// Candidates: oh_home (tags: [home, smarthome]), oh_cabin (tags: [cabin, smarthome])
// Union tags: [home, smarthome, cabin]

// Scoring:
smarthome profile (prefer_tags: [home, cabin, smarthome]):
  overlap = 3 tags → score = 3
  
intranet profile (prefer_tags: [router, network]):
  overlap = 0 tags → score = 0

// Result: infer primary = smarthome
```

### Profile Resolution Sources

```javascript
SOURCE_CONFIDENCE = {
  explicit: 1.0,      // User explicitly selected
  adapter_hint: 0.9,  // Adapter suggested in context
  llm: 0.7,           // LLM inferred from intent
  keyword: 0.5,       // Keyword match
  last: 0.35,         // Last used profile
  default: 0.2        // Default fallback
};
```

### Telemetry

```json
{
  "profileSource": "keyword",
  "profileInferred": false,
  "finalPrimaryProfileId": "smarthome"
}
```

---

## Capability Model

### Base Capabilities by Plugin

**OpenHAB** (8 capabilities):
```javascript
{
  id: "lights.set",
  description: "Control lights",
  examples: ["zapni", "vypni", "turn on"],
  operation: "hab_send_command"
}
```

**OpenWrt** (7 capabilities):
```javascript
{
  id: "wifi.password.set",
  description: "Change WiFi password",
  examples: ["wifi", "heslo", "ssid"],
  operation: "net_set_wifi_password"
}
```

**Notes** (7 capabilities):
```javascript
{
  id: "note.set",
  description: "Save note",
  examples: ["ulož", "zapamätaj", "save"],
  operation: "note_set"
}
```

### Adapter Customization

```yaml
# config/instances/oh_home.yaml
capabilities:
  inherit: true         # All base capabilities
  disables:
    - scenes.set        # Disable specific
  extras:
    - id: camera.snapshot
      description: "Get camera snapshot"
      examples: ["kamera", "foto"]
      operation: "hab_get_snapshot"
```

---

## Scoring & Selection

### Scoring Weights

```yaml
# config/assistant.yaml
planner:
  weights:
    semantic: 0.50      # Semantic similarity
    keyword: 0.20       # Keyword matching
    tags: 0.15          # Tag affinity
    lexicon: 0.15       # Lexicon matching
```

### Tag Affinity

```javascript
tag_affinity = |adapter.tags ∩ profile.prefer_tags| / |profile.prefer_tags|

// Example:
// profile.prefer_tags = [home, cabin]
// adapter.tags = [home, smarthome, main]
// overlap = 1 (home)
// tag_affinity = 1/2 = 0.5
```

### Selection Logic

```javascript
if (scoredCandidates.length === 0) {
  return { action: "no_capability" };
}

if (scoredCandidates.length === 1) {
  return { action: "execute", ... };
}

const delta = top1.score - top2.score;
const CONFIDENCE_THRESHOLD = 0.72;
const DELTA_THRESHOLD = 0.10;

if (top1.score >= CONFIDENCE_THRESHOLD && delta >= DELTA_THRESHOLD) {
  return { action: "execute", adapter: top1 };
} else {
  return { action: "disambiguate", options: [top1, top2] };
}
```

---

## ACL Integration

### Role-Based Capabilities

```yaml
acl:
  roles:
    admin:
      allow_capabilities: ["*"]
    
    parent:
      allow_capabilities:
        - "lights.*"
        - "wifi.*"
        - "note.*"
      deny_capabilities: []
    
    kid:
      allow_capabilities:
        - "lights.get"
        - "climate.get"
        - "note.get"
      deny_capabilities:
        - "wifi.*"
        - "firewall.*"
        - "*.set"       # Except note.set (allow has priority)
```

### Wildcard Patterns

- `*` → všetky capabilities
- `lights.*` → prefix match (lights.get, lights.set)
- `*.set` → suffix match (lights.set, wifi.set)

### Deny-First Logic

1. Check deny patterns → okamžite zamietni
2. Check allow patterns → povolí ak match
3. Default → zamietni

---

## Examples

### Example 1: Clear Profile (Keyword)

**User:** "zapni svetlo v obývačke"

```
1. Profile resolution: keyword "svetlo" → smarthome (confidence 0.5)
2. Capability: lights.set
3. Candidates: oh_home, oh_cabin
4. Lexicon: "obývačka" v oh_home
5. Scoring: oh_home=0.85, oh_cabin=0.55
6. Selection: oh_home (delta=0.30 > 0.10)
7. Execute: hab_send_command(Light_LivingRoom, ON)
```

**Telemetry:**
```json
{
  "profileSource": "keyword",
  "profileInferred": false,
  "finalPrimaryProfileId": "smarthome"
}
```

### Example 2: Profile Inference

**User:** "turn on the lights" (English, no clear keywords)

```
1. Profile resolution: no keyword → default (confidence 0.2) → UNCLEAR
2. Capability: lights.set
3. Candidates: oh_home (tags: [home, smarthome]), oh_cabin (tags: [cabin, smarthome])
4. Profile inference:
   - Union tags: [home, smarthome, cabin]
   - smarthome profile: overlap=3 → score=3 ✅
   - intranet profile: overlap=0 → score=0
   - Inferred: smarthome
5. Rebuild profileStack: { primary: smarthome, global }
6. Scoring: oh_home=0.75, oh_cabin=0.72
7. Selection: delta=0.03 < 0.10 → disambiguate
```

**Telemetry:**
```json
{
  "profileSource": "default",
  "profileInferred": true,
  "finalPrimaryProfileId": "smarthome"
}
```

### Example 3: Fallback to Global

**User:** "pridaj poznámku o Davidovi"

```
1. Profile: smarthome (current active)
2. Capability: note.set
3. Adapters in smarthome: NONE (nemá note.set)
4. Fallback to global profile
5. global_notes má note.set ✅
6. Execute: note_set(key="...", value="...")
```

### Example 4: ACL Deny

**User (role: kid):** "zmeň heslo na wifi"

```
1. Profile: intranet
2. Capability: wifi.password.set
3. Candidates: kidsweb, standardweb
4. ACL: kid má deny_capabilities: ["wifi.*"] ❌
5. Result: action="forbidden"
```

---

## Best Practices

### 1. Vždy definuj `global` profil

```yaml
profiles:
  - id: "global"
    name: "Global Services"
    prompt_fragments:
      - "prompts/profiles/global.md"
    # No fallback - global is root
```

### 2. Ostatné profily majú fallback

```yaml
profiles:
  - id: "smarthome"
    fallback_profile: "global"
  
  - id: "intranet"
    fallback_profile: "global"
```

### 3. Konzistentné tagy

```yaml
adapters:
  - id: "oh_home"
    tags: ["smarthome", "home", "main"]
  - id: "oh_cabin"
    tags: ["smarthome", "cabin"]

profiles:
  - id: "smarthome"
    prefer_tags: ["smarthome"]  # Match both
```

### 4. Default adapter pre hlavnú lokáciu

```yaml
profiles:
  - id: "smarthome"
    default_adapter: "oh_home"  # Domov default
```

### 5. ACL hints len ako dokumentácia

```yaml
profiles:
  - id: "smarthome"
    acl_hints:
      required_capabilities: ["lights.*"]
    # Reálne ACL je v acl.roles
```

---

## Debugging

### Zobraziť profile stack

```javascript
const { resolveProfileStack } = await import('./src/core/router/profile-resolver.mjs');

const stack = await resolveProfileStack({
  text: "zapni svetlo",
  user: "lubo",
  context: { cfg, role: 'parent' }
});

console.log(stack);
// { primary: 'smarthome', global: 'global' }
```

### Testovať profile routing

```bash
# CLI test
node test/router-cli.mjs --use-planner --msg "zapni svetlo" --role parent --actor lubo

# Output:
# Profile stack: [smarthome, global]
# Selected adapter: oh_home
# Capability: lights.set
```

### Telemetry logs

```bash
grep "PLANNER_TELEMETRY" logs/app.log | jq .
```

```json
{
  "profileSource": "keyword",
  "profileInferred": false,
  "finalPrimaryProfileId": "smarthome",
  "capabilityId": "lights.set",
  "action": "execute",
  "confidence": 0.856
}
```

---

## References

- [ARCHITECTURE.md](../ARCHITECTURE.md) - Celková architektúra
- [PROFILES_DESIGN.md](PROFILES_DESIGN.md) - Detailný design document
- [CONFIG_SCHEMA.md](CONFIG_SCHEMA.md) - JSON schemas
- [test/test-profile-resolver.mjs](../test/test-profile-resolver.mjs) - Unit testy
- [config/schema/profile.schema.json](../config/schema/profile.schema.json) - JSON schema

---

**End of Profiles Guide**
