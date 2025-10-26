# Profiles & Capability-Based Routing

> **Status:** Design Specification v1.0  
> **Date:** 2025-10-26  
> **Author:** System Architecture

## Table of Contents

1. [Overview](#overview)
2. [Problem Statement](#problem-statement)
3. [Core Concepts](#core-concepts)
4. [Profile Model](#profile-model)
5. [Capability Model](#capability-model)
6. [Profile Stack](#profile-stack)
7. [Planner Architecture](#planner-architecture)
8. [ACL Integration](#acl-integration)
9. [API Contracts](#api-contracts)
10. [Migration Guide](#migration-guide)
11. [Examples](#examples)

---

## Overview

This document specifies the **capability- and profile-based routing architecture** for the Assistant Gateway. The new architecture replaces the current domain-based routing with a more flexible, capability-oriented approach.

### Goals

✅ **Capability-based routing** - Intent → Capability → Adapter selection  
✅ **Profile abstraction** - Lightweight user/context-based preferences  
✅ **Profile stack** - Primary profile with global fallback  
✅ **ACL enforcement** - Capability-based access control  
✅ **Backward compatibility** - Shim layer for existing domain configs  
✅ **Deterministic scoring** - Tags, affinity, lexicon signals  

---

## Problem Statement

### Current Architecture Issues

**1. Domain rigidity**
- Domains are tightly coupled to specific instances
- Hard to share capabilities across domains
- No fallback mechanism (e.g., notes should be available everywhere)

**2. Routing complexity**
- Two-stage routing (domain → instance) is complex
- Semantic similarity scoring is opaque
- No clear capability model

**3. Limited flexibility**
- Cannot easily add new capabilities
- Adapters can't declare what they provide
- No user-specific preferences

**4. ACL coupling**
- ACL is domain-based, not capability-based
- Cannot fine-tune permissions per capability

### Proposed Solution

**Single-stage capability routing:**
```
User Input → Planner → Capability Match → Adapter Selection → Execution
              ↓
         Profile Stack (primary + global)
              ↓
         ACL Filter (capability-based)
              ↓
         Scoring (tags, affinity, signals)
```

---

## Core Concepts

### 1. **Plugin vs Adapter** (Unchanged)

**Plugin** = Technology driver (openhab, openwrt, notes)  
**Adapter** = Configured instance of a plugin (oh_home, kidsweb, global_notes)

```javascript
// Example adapter
{
  id: "oh_home",           // Adapter ID
  type: "openhab",         // Plugin type
  tags: ["home", "main"],  // NEW: Adapter tags
  capabilities: {          // NEW: Capabilities
    provides: [
      { id: "lights.get", examples: ["svetlo", "light"] },
      { id: "climate.get", examples: ["teplota", "temperature"] }
    ],
    disables: []           // Can disable base plugin capabilities
  }
}
```

### 2. **Capability**

A capability represents a **discrete action** an adapter can perform.

```typescript
interface Capability {
  id: string;              // "lights.get", "wifi.set"
  description: string;     // Human-readable
  examples: string[];      // Example phrases for matching
  params?: {               // Parameter schema (optional)
    required: string[];
    optional: string[];
  };
  tags?: string[];         // For grouping/filtering
}
```

**Example:**
```javascript
{
  id: "lights.set",
  description: "Turn lights on/off or adjust brightness",
  examples: [
    "zapni svetlo",
    "vypni svetlo v obývačke",
    "stlm svetlo na 50%",
    "turn on lights",
    "dim bedroom lights"
  ],
  params: {
    required: ["item"],
    optional: ["brightness", "color"]
  },
  tags: ["smart-home", "lighting"]
}
```

### 3. **Profile**

A profile is a **lightweight context** that defines:
- Preferred adapter tags
- Default adapter
- Prompt fragments to include
- ACL hints (optional)

```typescript
interface Profile {
  id: string;                    // "smarthome", "intranet", "global"
  name: string;                  // Display name
  prefer_tags?: string[];        // Preferred adapter tags
  default_adapter?: string;      // Default adapter ID
  prompt_fragments: string[];    // Paths to prompt files
  acl_hints?: {                  // Optional ACL hints
    required_capabilities?: string[];
    required_role?: string;
  };
  fallback_profile?: string;     // Default: "global"
}
```

**Example:**
```yaml
# Profile: smarthome
id: smarthome
name: "Smart Home Control"
prefer_tags: [home, cabin]
default_adapter: oh_home
prompt_fragments:
  - prompts/profiles/smarthome.md
acl_hints:
  required_capabilities: [lights.*, climate.*]
fallback_profile: global
```

### 4. **Profile Stack**

A user's active context consists of:
1. **Primary profile** - Current active profile (e.g., "smarthome")
2. **Global profile** - Always available fallback

```javascript
{
  primary: profileSmarthome,   // Preferred profile
  global: profileGlobal        // Fallback for notes, general tasks
}
```

**Resolution order:**
1. Try primary profile adapters (filtered by prefer_tags, ACL)
2. If no match, try global profile adapters
3. If still no match → "no capability available"

---

## Profile Model

### Profile Configuration

Profiles are defined in `config.yaml`:

```yaml
profiles:
  - id: smarthome
    name: "Smart Home"
    prefer_tags: [home, cabin]
    default_adapter: oh_home
    prompt_fragments:
      - prompts/profiles/smarthome.md
    acl_hints:
      required_capabilities: [lights.*, scenes.*, climate.*]
    fallback_profile: global

  - id: intranet
    name: "Network Management"
    prefer_tags: [router, main-network]
    default_adapter: kidsweb
    prompt_fragments:
      - prompts/profiles/intranet.md
    acl_hints:
      required_capabilities: [wifi.*, dhcp.*, firewall.*]
    fallback_profile: global

  - id: global
    name: "Global Services"
    prefer_tags: [global]
    prompt_fragments:
      - prompts/profiles/global.md
    # No fallback - global is the root
```

### Profile Resolution

**Active profile** is resolved from:

1. **Explicit user selection** (stored in notes)
   ```javascript
   await notes.note_get({ key: `profile.${actor}.active_profile` })
   // → "smarthome"
   ```

2. **Intent detection** (keyword/semantic matching)
   ```javascript
   // User: "zapni svetlo"
   // → Keywords match "smarthome" profile
   ```

3. **Last used profile** (cached in notes)
   ```javascript
   await notes.note_get({ key: `profile.${actor}.last_profile` })
   ```

4. **Default fallback** → `global`

### Profile Prompt Fragments

Each profile can include multiple prompt fragments:

```markdown
<!-- prompts/profiles/smarthome.md -->
# Smart Home Profile

You control smart home devices in two locations:
- **Home** (oh_home adapter): Living room, bedroom, kitchen
- **Cabin** (oh_cabin adapter): Main room, sauna

## Available Capabilities

### Lights Control
- Get light status: `call_tool(plugin="openhab", instance="oh_home", op="hab_get_item", args={"item": "Light_LivingRoom"})`
- Set light: `call_tool(plugin="openhab", instance="oh_home", op="hab_send_command", args={"item": "Light_LivingRoom", "command": "ON"})`

### Climate Control
- Get temperature: `call_tool(plugin="openhab", instance="oh_home", op="hab_get_item", args={"item": "Temperature_LivingRoom"})`

## Examples
- "Aká je teplota v obývačke?" → oh_home, hab_get_item
- "Zapni svetlo na chate" → oh_cabin, hab_send_command
```

---

## Capability Model

### Base Capabilities by Plugin

Each plugin defines **base capabilities** it can provide:

#### OpenHAB Plugin
```javascript
export const BASE_CAPABILITIES = [
  {
    id: "lights.get",
    description: "Get light status",
    examples: ["svetlo", "žiarovka", "light", "lamp"],
    operation: "hab_get_item",
    params: { required: ["item"] }
  },
  {
    id: "lights.set",
    description: "Control lights (on/off/dim)",
    examples: ["zapni", "vypni", "stlm", "turn on", "turn off"],
    operation: "hab_send_command",
    params: { required: ["item", "command"] }
  },
  {
    id: "scenes.get",
    description: "Get scene status",
    examples: ["scéna", "scene"],
    operation: "hab_get_item"
  },
  {
    id: "scenes.set",
    description: "Activate scene",
    examples: ["aktivuj scénu", "activate scene"],
    operation: "hab_send_command"
  },
  {
    id: "climate.get",
    description: "Get temperature/climate",
    examples: ["teplota", "temperature", "termostat"],
    operation: "hab_get_item"
  },
  {
    id: "climate.set",
    description: "Set temperature/climate",
    examples: ["nastav teplotu", "set temperature"],
    operation: "hab_send_command"
  },
  {
    id: "blinds.get",
    description: "Get blinds/shutters position",
    examples: ["roleta", "žalúzia", "blinds", "shutters"],
    operation: "hab_get_item"
  },
  {
    id: "blinds.set",
    description: "Control blinds (up/down)",
    examples: ["zdvihni", "spusť", "open", "close"],
    operation: "hab_send_command"
  }
];
```

#### OpenWrt Plugin
```javascript
export const BASE_CAPABILITIES = [
  {
    id: "wifi.get",
    description: "Get WiFi configuration",
    examples: ["wifi", "ssid", "heslo", "password"],
    operation: "net_get_wifi"
  },
  {
    id: "wifi.set",
    description: "Configure WiFi",
    examples: ["zmeň heslo", "change password", "nastav wifi"],
    operation: "net_set_wifi"
  },
  {
    id: "dhcp.get",
    description: "Get DHCP configuration",
    examples: ["dhcp", "ip adresy", "leases"],
    operation: "net_get_dhcp"
  },
  {
    id: "firewall.get",
    description: "Get firewall rules",
    examples: ["firewall", "pravidlá", "rules"],
    operation: "net_get_firewall"
  },
  {
    id: "devices.list",
    description: "List connected devices",
    examples: ["zariadenia", "devices", "klienti"],
    operation: "net_list_devices"
  },
  {
    id: "device.block",
    description: "Block/unblock device",
    examples: ["zablokuj", "odblokuj", "block", "unblock"],
    operation: "net_block_device"
  },
  {
    id: "quota.get",
    description: "Get bandwidth quota",
    examples: ["kvóta", "quota", "spotreba"],
    operation: "net_get_quota"
  }
];
```

#### Notes Plugin
```javascript
export const BASE_CAPABILITIES = [
  {
    id: "note.get",
    description: "Get specific note by key",
    examples: ["poznámka", "note", "načítaj"],
    operation: "note_get"
  },
  {
    id: "note.set",
    description: "Save/update note",
    examples: ["ulož", "zapamätaj", "save", "remember"],
    operation: "note_set"
  },
  {
    id: "notes.list",
    description: "List all notes",
    examples: ["zoznam", "list", "všetky poznámky"],
    operation: "notes_list"
  },
  {
    id: "notes.search",
    description: "Search notes by prefix",
    examples: ["hľadaj", "search"],
    operation: "notes_search"
  },
  {
    id: "notes.semantic_search",
    description: "Semantic search in notes",
    examples: ["nájdi poznámky o", "find notes about"],
    operation: "notes_semantic_search"
  },
  {
    id: "note.delete",
    description: "Delete note",
    examples: ["vymaž", "delete", "odstráň"],
    operation: "note_delete"
  }
];
```

### Adapter Capability Customization

Adapters can **customize** capabilities:

```yaml
# config/instances/oh_home.yaml
id: oh_home
type: openhab
tags: [home, main]
capabilities:
  # Inherit all base capabilities from openhab plugin
  inherit: true
  
  # Disable specific capabilities
  disables:
    - scenes.set   # No scene control at home
  
  # Add extra capabilities (adapter-specific)
  extras:
    - id: camera.snapshot
      description: "Get camera snapshot"
      examples: ["kamera", "snapshot", "fotka"]
      operation: "hab_get_snapshot"

# config/instances/kidsweb.yaml
id: kidsweb
type: openwrt
tags: [router, kids, main-network]
capabilities:
  inherit: true
  # All base openwrt capabilities enabled
```

### Capability Registry

At startup, the system builds a **capability registry**:

```javascript
{
  "oh_home": {
    adapterId: "oh_home",
    pluginType: "openhab",
    tags: ["home", "main"],
    capabilities: [
      { id: "lights.get", operation: "hab_get_item", examples: [...] },
      { id: "lights.set", operation: "hab_send_command", examples: [...] },
      { id: "climate.get", operation: "hab_get_item", examples: [...] },
      // ... (scenes.set disabled)
    ]
  },
  "oh_cabin": {
    adapterId: "oh_cabin",
    pluginType: "openhab",
    tags: ["cabin"],
    capabilities: [...]
  },
  "kidsweb": {
    adapterId: "kidsweb",
    pluginType: "openwrt",
    tags: ["router", "kids", "main-network"],
    capabilities: [
      { id: "wifi.get", operation: "net_get_wifi", examples: [...] },
      { id: "device.block", operation: "net_block_device", examples: [...] },
      // ...
    ]
  },
  "global_notes": {
    adapterId: "global_notes",
    pluginType: "notes",
    tags: ["global"],
    capabilities: [
      { id: "note.get", operation: "note_get", examples: [...] },
      { id: "notes.list", operation: "notes_list", examples: [...] },
      // ...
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
