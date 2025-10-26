# Test Suite - Capability-Based Routing

Tento adresár obsahuje testy pre novú capability-based architektúru.

## Štruktúra testov

### Unit testy (Node.js ESM)

**test/test-planner.mjs**
- Testuje `src/core/router/planner.mjs`
- 7 test cases:
  - PLANNER-01: Single high-confidence match → auto-execute
  - PLANNER-02: Multi-match with close scores → disambiguate
  - PLANNER-03: Notes request in smarthome context → global_notes
  - PLANNER-04: detectCapability() keyword matching
  - PLANNER-05: scoreCandidates() hybrid scoring
  - PLANNER-06: selectAdapter() thresholds (auto vs disambiguate)
  - PLANNER-07: Override thresholds to force auto-execute

**test/test-acl.mjs**
- Testuje `src/router/rbac.mjs` (isCapabilityAllowed)
- 7 test cases:
  - ACL-01: Admin wildcard "*" allows all
  - ACL-02: Prefix wildcard "wifi.*"
  - ACL-03: Suffix wildcard "*.set"
  - ACL-04: Deny-first logic
  - ACL-05: Kid role restrictions
  - ACL-06: Parent role permissions
  - ACL-07: Guest role minimal permissions

**test/test-profile-resolver.mjs**
- Testuje `src/core/router/profile-resolver.mjs`
- 8 test cases:
  - PROFILE-01: Profile stack resolution (primary + global)
  - PROFILE-02: Last profile reused for same user
  - PROFILE-03: Smarthome keywords trigger smarthome profile
  - PROFILE-04: Intranet keywords trigger intranet profile
  - PROFILE-05: Notes requests fallback to global profile
  - PROFILE-06: Migration from last_domain to last_profile
  - PROFILE-07: Fallback to global when no strong signal
  - PROFILE-08: Profile persists across multiple requests

### Integration testy

**test/test-planner-integration.sh** (Bash)
- End-to-end testy cez `router-cli.mjs --use-planner`
- 10 scenárov:
  1. Lights control → oh_home/oh_cabin execute
  2. Temperature query → disambiguate
  3. Notes request → global_notes execute
  4. WiFi password → kidsweb/standardweb execute
  5. Kid role denied → forbidden
  6. Parent role allowed → execute
  7. Scene activation → oh_home execute
  8. Blinds control → execute
  9. Device listing → execute
  10. Guest role read-only → execute

**test/test-new-architecture.mjs**
- Testuje kompletný stack novej architektúry
- 6 test blokov:
  1. Konfigurácia adaptérov (oh_home, oh_cabin, kidsweb, standardweb, global_notes)
  2. Konfigurácia profilov (smarthome, intranet, global)
  3. ACL konfigurácia (admin, parent, kid, guest)
  4. Planner routing - smarthome query
  5. Planner routing - intranet query
  6. ACL enforcement - kid role denied

**test/router-cli.mjs** (CLI tool + test runner)
- CLI nástroj pre manuálne testovanie
- **DEFAULT**: Nová capability-based routing (planner.mjs)
- `--use-legacy`: Legacy domain-router (deprecated)
- Použitie:
  ```bash
  # Default: capability-based planner
  node test/router-cli.mjs --msg "zapni svetlo" --role admin
  
  # Legacy (deprecated)
  node test/router-cli.mjs --msg "zapni svetlo" --use-legacy
  ```

## Spustenie testov

### Všetky unit testy
```bash
node test/test-planner.mjs
node test/test-acl.mjs
node test/test-profile-resolver.mjs
```

### Integration testy
```bash
bash test/test-planner-integration.sh
node test/test-new-architecture.mjs
```

### Manuálne testovanie (CLI)
```bash
# Capability-based planner (DEFAULT)
node test/router-cli.mjs --msg "zapni svetlo v obývačke" --role admin --actor lubo

# Disambiguation test
node test/router-cli.mjs --msg "aká je teplota" --role admin

# ACL test (kid denied)
node test/router-cli.mjs --msg "zmeň heslo na wifi" --role kid

# JSON output
node test/router-cli.mjs --msg "zoznam poznámok" --json

# Legacy domain-router (deprecated)
node test/router-cli.mjs --msg "zapni svetlo" --use-legacy
```

## Test coverage

### Planner (planner.mjs)
- ✅ Capability detection (keyword matching)
- ✅ Hybrid scoring (semantic + keyword + tags + lexicon)
- ✅ Threshold-based selection (auto-execute vs disambiguate)
- ✅ Profile stack resolution
- ✅ Multi-adapter scenarios
- ✅ Configurable thresholds override

### ACL (rbac.mjs)
- ✅ Wildcard patterns (*, prefix.*, *.suffix)
- ✅ Deny-first logic (deny precedence over allow)
- ✅ Role-based permissions (admin, parent, kid, guest)
- ✅ Capability-based access control

### Profile Resolver (profile-resolver.mjs)
- ✅ Profile stack [primary, global]
- ✅ Last profile persistence (stored in notes)
- ✅ Signal-based profile switching
- ✅ Migration from last_domain to last_profile
- ✅ Fallback behavior

### End-to-end flows
- ✅ Execute action (smarthome + intranet adapters)
- ✅ Forbidden action (ACL denied by role)
- ✅ Disambiguate action (multi-match scenario)
- ✅ No_capability action (no matching capability)
- ✅ Global notes routing

## Očakávané výsledky

### Unit testy
Všetky by mali prejsť s `✅ PASSED` statusom:
```
🧪 PLANNER UNIT TESTS
======================================================================
✅ PLANNER-01: Single high-confidence match → auto-execute
✅ PLANNER-02: Multi-match with close scores → disambiguate
...
Results: 7 passed, 0 failed (7 total)
```

### Integration testy
CLI tool by mal ukázať routing pre každý scenár:
```
📋 Example 1: Execute action
Message: "zapni svetlo v obývačke"
Role: admin  Actor: lubo
Action: execute
Selected adapter: oh_home
Capability: lights.set
Confidence: 0.856
Plugin: openhab
Operation: hab_send_command

📋 Example 2: Disambiguate action
Message: "aká je teplota"
Role: admin  Actor: lubo
Action: disambiguate
Reason: Multiple adapters match with similar confidence
Options:
  - oh_home: Smart Home Control (85%)
  - oh_cabin: Cabin Home Control (82%)

📋 Example 3: Forbidden action
Message: "zmeň heslo na wifi"
Role: kid  Actor: danka
Action: forbidden
Capability: wifi.password
Reason: Nemáš oprávnenie na túto akciu (wifi.password). Tvoja rola: kid

📋 Example 4: No capability action
Message: "spusti raketu na mesiac"
Role: admin  Actor: lubo
Action: no_capability
Reason: Neviem určiť, čo máte na mysli. Skúste inú formuláciu.
```

## Poznámky

- Testy používajú `loadConfig()` pre načítanie `config/assistant.yaml`
- Unit testy sú izolované, nemenia stav systému
- Integration testy volajú skutočný planner a dispatcher
- CLI tool umožňuje manuálne testovanie s rôznymi rolami a profilmi
- Všetky testy sú ESM (.mjs), kompatibilné s Node.js 18+

## Backward compatibility

Router-cli.mjs teraz používa **planner ako default**:
- **Default**: Capability-based planner (odporúčané)
- `--use-legacy`: Legacy domain-router (deprecated)

### Migrácia testov

**OLD (domain-based):**
```javascript
const domain = result.domain;  // "my-smarthome", "my-intranet", "general"
```

**NEW (capability-based):**
```javascript
const action = result.action;              // "execute", "forbidden", "disambiguate", "no_capability"
const adapterId = result.selectedAdapterId; // "oh_home", "kidsweb", "global_notes"
const capability = result.capabilityId;     // "lights.set", "wifi.password", "note.get"
const plugin = result.plugin;               // "openhab", "openwrt", "notes"
const operation = result.operation;         // "hab_send_command", "ssh_exec", "note_get"
```

### Legacy testy

Staré domain-based testy boli presunuté do `test/legacy/`:
- `test/legacy/test-bm25.mjs` - BM25 keyword scoring (deprecated)
- `test/legacy/README.md` - Dokumentácia legacy testov

Všetky produkčné testy teraz používajú capability-based routing.
