# Changelog

## [2025-10-30] - TTS Configuration Refactoring

### Changed
- **TTS Configuration** - Moved to separate file for better modularity
  - `config/tts.yaml` - Standalone TTS configuration file with detailed comments
    * All TTS settings: `ip_mode`, `mac_mode`, `ssml`, `replacements`
    * Slovak pronunciation examples and usage patterns
    * Comprehensive inline documentation
  - `config/assistant.yaml` - Now references external TTS config:
    * `tts: "config/tts.yaml"` instead of inline object
  - `src/core/loader.mjs` - Enhanced with config reference resolution:
    * `resolveConfigReferences()` - Auto-loads referenced YAML files
    * Detects `.yaml`/`.yml` file paths and replaces with loaded object
    * Non-breaking fallback if referenced file doesn't exist
  - Documentation updated:
    * `docs/TTS_AUDIO_HINTS.md` - Updated config paths
    * `docs/TTS_CUSTOM_REPLACEMENTS.md` - Updated config examples
    * `docs/CONFIG_SCHEMA.md` - Updated TTS schema (string | object)
    * `README.md` - Updated TTS configuration section

### Added
- `test/test-tts-config-load.mjs` - Integration test for external TTS config loading

### Migration
No breaking changes. Old inline TTS config still works, but external file is recommended.

---

## [2025-10-29] - Overlay Profiles Implementation

### Added
- **Overlay Profiles System** - Contextual prompt layers with auto-activation and TTL
  - `config/schema/profile.schema.json` - Extended profile schema:
    * `type` field: `"standard"` (default) or `"overlay"`
    * `overlay` object with fields: `scope`, `ttl_seconds`, `aliases`, `auto_activate`, `end_keywords`
  - `config/assistant.yaml` - Example overlay profile:
    * `wifi-troubleshooting` overlay with auto-activation on wifi keywords
    * TTL: 900s (15 min), scope: session
    * End keywords: "koniec wifi", "hotovo wifi"
  - `src/core/router/profile-resolver.mjs` - Overlay stack resolution:
    * `resolveOverlayStack(actor, userInput, cfg, notesPlugin)` - Main resolution function
      - Loads active overlays from notes storage
      - Enforces TTL expiration
      - Detects end keywords → removes overlays
      - Detects auto-activation triggers (keywords/regex)
      - Persists updated state to notes
      - Returns array of active overlay profile objects with TTL info
    * `activateOverlay(actor, overlayId, cfg, notesPlugin)` - Manual activation
    * `deactivateOverlay(actor, overlayId, cfg, notesPlugin)` - Manual deactivation
    * `clearOverlays(actor, notesPlugin)` - Clear all active overlays
    * `getActiveOverlays(actor, notesPlugin)` - Get active overlays (without processing)
  - `src/core/router/planner.mjs` - Overlay-aware routing:
    * Calls `resolveOverlayStack()` before profile resolution
    * Adds `overlays` array to `profileStack` object
    * `scoreTagAffinity(adapterTags, profileStack)` - Layered tag scoring:
      - Overlay tags weight: 1.0 (highest)
      - Primary tags weight: 0.6
      - Global tags weight: 0.3
    * Overlay boost: +0.2 for candidates matching overlay tags
    * Telemetry: `overlayCount`, `overlayIds`, `overlayStack` with TTL remaining
  - `src/core/prompt/prompt-builder.mjs` - Overlay prompt integration:
    * Overlay fragments assembled BEFORE primary/global
    * Deduplication by file path and first heading
    * HTML comments mark layers: `<!-- OVERLAY: id -->`, `<!-- PRIMARY: id -->`, `<!-- GLOBAL -->`
  - `src/server.mjs` - Overlay NL commands:
    * `parseOverlayCommand(input, actor, cfg, notesPlugin)` - Command parser
    * Commands: `overlay help`, `overlay list`, `overlay on <id>`, `overlay off <id>`, `overlay clear`
    * Runs BEFORE planner to process commands first
    * `/api/whoami` endpoint enhanced with `activeOverlays` array (id, scope, ttlRemaining, startedAt)
  - `test/test-profiles-overlay.mjs` - Overlay test suite:
    * Test 1: Auto-activation by keywords
    * Test 2: Planner with overlay preference (kidsweb selection)
    * Test 3: End keywords deactivation
    * Test 4: Manual activation/deactivation
    * Test 5: TTL expiration (simulated)
    * Test 6: Clear all overlays
  - `prompts/overlays/wifi-troubleshooting.md` - Example overlay prompt template
  - `docs/OVERLAY_PROFILES.md` - Complete overlay profiles guide (documentation)

### Changed
- `src/core/router/profile-resolver.mjs` - Refactored to ESM module structure
- `config/assistant.yaml` - Added example `wifi-troubleshooting` overlay profile
- Telemetry enhanced with overlay metadata in all planner decisions

### Documentation
- `docs/OVERLAY_PROFILES.md` - New comprehensive overlay guide
- `CHANGELOG.md` - This entry

---

## [2025-10-29] - Profile Inference & Documentation Modernization

### Added
- **Profile Inference System** - Automatic profile detection when primary profile is unclear
  - `src/core/router/profile-resolver.mjs` - Extended with metadata return and inference logic:
    * `resolveActiveProfile()` now returns `{ profile, source, confidence }` instead of just profile
    * 6 resolution sources with confidence scores: explicit (1.0), adapter_hint (0.9), llm (0.7), keyword (0.5), last (0.35), default (0.2)
    * `inferProfileFromCandidates(candidates, cfg, actor, lastProfileId)` - NEW function (60 lines)
      - Builds union of all candidate adapter tags
      - Scores each profile by tag overlap with union
      - Tie-breakers: +1 if candidate has profile.default_adapter, +0.1 if profile matches lastProfileId
      - Returns best profile (score > 0) or null
    * `getLastProfileId(actor, notesPlugin)` - NEW function (20 lines)
      - Fetches from notes key: `profile.{actor}.last_profile`
      - Used as tie-breaker in inference
  - `src/core/router/planner.mjs` - Integration with profile inference (Step 4.5):
    * After ACL filtering, calls `resolveActiveProfile()` to get metadata
    * Checks if `primaryIsUnclear`: no profile OR profile.id === 'global' OR source in ['last', 'default'] OR confidence < 0.5
    * If unclear AND candidates exist:
      - Fetches `lastProfileId` via `getLastProfileId()`
      - Calls `inferProfileFromCandidates()` to infer best profile from candidate tags
      - Rebuilds `profileStack` with inferred primary profile
      - Sets `profileInferred = true` telemetry flag
    * Scoring happens AFTER inference (uses final profileStack for tag-affinity boost)
    * Defensive fallback: profileStack defaults to `{ primary: global, global }` if still null
  - **Telemetry Updates** in `logPlannerDecision()`:
    * `profileSource` - Original resolution source (explicit, adapter_hint, llm, keyword, last, default)
    * `profileInferred` - Boolean flag indicating if inference ran
    * `finalPrimaryProfileId` - Final profile ID used after inference
  - **Test script** `test-profile-inference.sh` - Standalone bash test with 2 scenarios:
    * Test 1: Slovak keyword "zapni svetlo v obyvacke" (clear profile via keyword)
    * Test 2: English "turn on the lights" (unclear profile, should trigger inference)

### Changed
- **Documentation Modernization** - Updated all major docs to reflect current architecture:
  - `ARCHITECTURE.md` - Removed legacy domain references, added profile inference section
  - `PROJECT_STRUCTURE.md` - Updated core system structure (planner, profile-resolver, memory, rbac)
  - `docs/PROFILES.md` - Complete rewrite (780 lines):
    * Removed old domain-based content and legacy migration guides
    * Added profile inference documentation with examples
    * Added scoring & selection algorithms
    * Added telemetry examples and debugging tips
    * Consolidated Slovak + English content into unified guide
  - All docs now use "profiles" terminology (not "domains")
  - Removed all references to `_legacy` mappings and domain-router shims

### Removed
- **Legacy Architecture References** - Cleaned from all documentation:
  - Removed "Staré (Domain-based)" vs "Nové (Profile-based)" sections
  - Removed `_legacy` config sections from examples
  - Removed "Backward compatibility" and migration guides (implementation complete)
  - Removed domain-router references (fully replaced by planner)
- `docs/PROFILES_OLD.md` - Archived old documentation

- **Memory System** - Per-profile conversational memory with LLM-based summarization
  - `src/core/memory/memory-store.mjs` - Storage wrapper over notes adapter with 8 core functions:
    * `appendEvent()` - Save conversation events with PII redaction and deduplication
    * `getRecents()` - Fetch recent events ordered by timestamp
    * `semanticSearch()` - Vector similarity search for relevant past conversations
    * `getSummary()` / `setSummary()` - Manage rolling summaries
    * `countEvents()` / `pruneKeepLast()` / `clearEvents()` - Event management
  - `src/core/memory/memory-summarizer.mjs` - OpenAI-based event summarization
    * Auto-triggers after 50 events (configurable)
    * Uses GPT-4o-mini to extract durable facts and decisions
    * Keeps last 10 events after summarization
  - `src/core/memory/index.mjs` - Module exports
  - **Server Integration** (`src/server.mjs`):
    * Automatic memory injection into prompts before each LLM call
    * Memory fragment includes: summary + recent events + semantic matches
    * Combined scoring: 0.6×semantic_similarity + 0.4×recency_weight
    * Event storage after each conversation with auto-summarization
  - **API Endpoints**:
    * `GET /api/memory?profile={id}&actor={name}&limit={n}` - Fetch memory data
    * `DELETE /api/memory?profile={id}&actor={name}` - Clear all events
    * `POST /api/memory/summarize?profile={id}&actor={name}` - Manual summarization
  - **Configuration** (`config/assistant.yaml` → `memory` section):
    * `enabled: true` - Enable/disable memory system
    * `redact_pii: false` - PII redaction (emails, phones)
    * `summarize_after: 50` - Auto-summarize threshold
    * `keep_after_summary: 10` - Events to keep after summarization
    * `recency_events: 5` - Number of recent events to include
    * `semantic_top_k: 3` - Number of semantic matches to fetch
    * `min_score: 0.3` - Minimum semantic similarity score
    * `summarizer_model: gpt-4o-mini` - LLM model for summarization
    * `overlay_merge_on_close: true` - Merge overlay memory on close
  - **Storage Architecture**:
    * Hierarchical keys: `memory.{actor}.{profileId}.event.{timestamp}`
    * Summary keys: `memory.{actor}.{profileId}.summary`
    * Overlay support: `memory.{actor}.overlay.{overlayId}.*`
    * Content deduplication via SHA256 hashing (first 16 chars)
  - `buildProfileMemoryFragment()` in `src/core/prompt/prompt-builder.mjs`
    * Fetches summary, recent events, and semantic matches in parallel
    * Deduplicates by content hash, ranks by combined score
    * Returns markdown fragment for LLM context injection
- `config/users.yaml` - External user/role configuration
- `config/USERS_CONFIG.md` - Detailed user configuration documentation
- `config/README_USERS.md` - Quick reference guide
- `docs/MIGRATION_USERS_CONFIG.md` - Migration guide for users config
- `test/test-users-config.mjs` - User configuration test script
- `test/test-adapters-load.mjs` - Adapter loading test script
- `test/test-memory-store.mjs` - Comprehensive memory system test (11 test steps)
- `src/core/auth/load-users-config.mjs` - External users config loader
- Deprecated warnings in `src/core/router/instance-router.mjs`
- Backward compatibility fallbacks in all modules: `cfg.adapters || cfg.instances`

### Changed
- **[BREAKING]** User identification and RBAC configuration externalized to `config/users.yaml`
  - Moved `auth.ip_to_user_map`, `auth.ip_cidr_to_user`, and `auth.roles` from `assistant.yaml` to `users.yaml`
  - Added `auth.users_config` reference in `assistant.yaml` to load external user config
  - New loader: `src/core/auth/load-users-config.mjs`
  - Migration guide in `config/USERS_CONFIG.md`
- **Memory System Refactoring** - Fixed API pattern mismatch (critical bugfix):
  * All 8 memory-store functions refactored to use `dispatchToolCall()` instead of direct adapter calls
  * Changed parameter signature: removed `notesAdapter`, added `cfg` + `notesInstanceId`
  * Updated dependent modules: `memory-summarizer.mjs`, `prompt-builder.mjs`
  * Correct pattern: `dispatchToolCall({plugin: 'notes', instance: 'global_notes', op, args}, cfg)`
- **Server Integration** (`src/server.mjs`):
  * `runOneDomain()` now accepts `actor` parameter for memory context
  * Builds memory fragment before LLM call (35 lines added)
  * Saves events after successful conversations (26 lines added)
  * Calls `summarizeIfNeeded()` to auto-summarize when threshold reached
  * Total: ~200 lines modified/added for memory integration

### Removed
- **[BREAKING]** `instances` section removed from `config/assistant.yaml`
  - All code now uses `adapters` section exclusively
  - Backward compatibility maintained: code checks `cfg.adapters || cfg.instances`
  - Deprecated modules (instance-router.mjs, domain-router.mjs) still use old structure
- Legacy `_legacy` section removed from `config/assistant.yaml` (domain ↔ profile mappings)
- Deprecated domain-based routing code simplified in `src/plugins/notes/notes-adapter.mjs`
- Notes plugin now always uses `global_notes` instead of attempting domain-based routing

### Fixed
- **Memory System API Pattern** - Fixed critical bug in memory-store functions:
  * All 8 functions (`appendEvent`, `getRecents`, `semanticSearch`, `getSummary`, `setSummary`, `countEvents`, `pruneKeepLast`, `clearEvents`)
  * Changed from incorrect `notesAdapter.operations.*()` to correct `dispatchToolCall()` pattern
  * Added dynamic dispatcher import: `const { dispatchToolCall } = await import('../exec/dispatcher.mjs')`
  * Fixed parameter signatures: removed `notesAdapter`, added `cfg` and `notesInstanceId='global_notes'`
  * Impact: Memory system now correctly uses dispatcher API for all notes operations
- **Memory Integration in Disambiguate** - Fixed missing `actor` parameter:
  * `runOneDomain()` in disambiguate case now receives `actor` parameter
  * Enables memory system to work correctly when planner returns multiple options
  * Fix: Added `actor` to `runOneDomain({ userInput, instances, profileStack, actor })` call in disambiguate branch
- `src/core/exec/dispatcher.mjs` - Now uses `adapters` section with fallback to `instances`
- `src/core/prompt/prompt-builder.mjs` - Adapter lookup supports both sections, memory fragment updated
- `src/cli/build-index.mjs` - Supports adapters and instances
- `src/cli/show-all-notes.mjs` - Supports adapters and instances

---

Všetky významné zmeny v projekte budú dokumentované v tomto súbore.

Formát vychádza z [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

---

## [2025-10-21] - Major Refactoring: Separation of Concerns

### Added
- **`prompts/instances/`** - Instance-specific AI instructions (*.md files)
- **`prompts/plugins/`** - Generic plugin documentation
- **`config/instances/`** - Instance configurations (*.yaml files)
- **`data/instances/`** - Instance data files (notes.db, vectors.db)
- **`secrets/instances/`** - SSH keys and sensitive credentials
- **`secrets/README.md`** - Documentation for secrets directory
- **`data/README.md`** - Documentation for data directory
- **`.gitignore`** - Added rules for `secrets/`, `data/`, `assistant.config.yaml`

### Changed
- **Directory Structure** - Complete separation of prompts, configs, and data:
  * `instances/*/` → Split into `prompts/instances/`, `config/instances/`, `data/instances/`, `secrets/instances/`
  * `assistant.config.yaml` → `config/assistant.yaml` (old file removed from git)
  * Instructions now in `prompts/instances/{instance_id}.md` (e.g. `kidsweb.md`, `oh_home.md`)
  * Configs now in `config/instances/{instance_id}.yaml`
  * SSH keys now in `secrets/instances/{instance_id}_ssh_key`
  * SQLite databases now in `data/instances/` (notes.db, vectors.db)

- **`src/core/loader.mjs`** - Updated config search paths:
  * Primary: `config/assistant.yaml`
  * Fallback: `assistant.config.yaml`

- **`src/core/prompt/prompt-builder.mjs`** - Simplified instruction loading:
  * Reads from `prompts/instances/{instance_id}.md`
  * Removed complex config.yaml parsing for instructions_file

- **`src/core/exec/dispatcher.mjs`** - Refactored instance initialization:
  * Reads configs from `config/instances/{instance_id}.yaml`
  * Uses `driver` field from config (not folder-based inference)
  * Base path = project root (adapters resolve specific paths)

- **`src/plugins/notes/notes-adapter.mjs`** - Updated data paths:
  * `notes.db` resolved to `data/instances/notes.db`
  * `vectors.db` resolved to `data/instances/vectors.db`

- **`config/instances/kidsweb.yaml`** - Updated SSH key path: `./secrets/instances/kidsweb_ssh_key`
- **`config/instances/standardweb.yaml`** - Updated SSH key path: `./secrets/instances/standardweb_ssh_key`
- **`config/instances/global_notes.yaml`** - Updated driver: `notes` (not `sqlite`)

### Removed
- **`instances/`** - Old directory structure completely removed
- **`assistant.config.yaml`** - Removed from git tracking (now in `.gitignore`)

### Security
- ✅ **`secrets/`** directory ignored by git
- ✅ **`data/`** directory ignored by git  
- ✅ Only structure (`.gitkeep`, `README.md`) committed
- ✅ SSH keys and databases never committed

### Architecture Impact
- **3-layer separation achieved:**
  1. **Prompts** = AI instructions (WHAT to do) - Committed to git
  2. **Configs** = Technical settings (HOW to connect) - Committed to git
  3. **Data/Secrets** = Runtime state and credentials - NOT committed (`.gitignore`)

- **Benefits:**
  * Clear separation of concerns
  * Easier to version control (prompts/configs) vs ignore (data/secrets)
  * Scalable structure for multi-instance deployments
  * Simplified adapter logic (no path inference from folder structure)
  * Security: sensitive data never accidentally committed

---

## [2025-10-21] - Final Cleanup: Remove Empty Dirs & Consolidate Kidsweb

### Added
- **`src/server.mjs`** - Startup prerequisites check:
  - ✅ OPENAI_API_KEY configured
  - ✅ Configuration files existence (assistant.config.yaml, system_prompt.md, etc.)
  - Zobrazuje sa pri každom štarte servera
- **`instances/openwrt/kidsweb/kidsweb.md`** - Rozšírená sekcia "Mapovanie zariadení na používateľov"
  - **KRITICKÉ:** Hostname v poznámkach ≠ hostname v net_list (dynamické prideľovanie IP)
  - **POVINNÉ:** Pri otázkach o spotrebe VŽDY zavolať `quota_status` (nie len notes_search + net_list)
  - Workflow pre otázky typu "Davidove zariadenia", "koľko času má David?", "spotreba internetu"
  - Správne použitie notes_search + net_list + **quota_status** + párovanie všetkých troch zdrojov
  - Ukladanie IP adries do poznámok: `device_ip_<hostname>` pre statické mapovanie
  - Detekcia offline zariadení (hostname nie je v net_list)
  - Príklady ✅ SPRÁVNE vs ❌ NESPRÁVNE odpovede
  - **Opravuje:** 
    * Nesprávne párovanie zariadení (napr. Galaxy-A21s vs DESKTOP-SV2363V na rovnakej IP)
    * AI hovorí "potrebujem získať štatistiky" ale ich nezíska → musí zavolať quota_status

### Changed
- **`kidsweb-adapter.mjs`** - Konečné umiestnenie: `src/instances/kidsweb/`
  - Pôvodne: `src/plugins/kidsweb/` → dočasne: `instances/openwrt/kidsweb-plugin/` → finálne: `src/instances/kidsweb/`
  - Dôvod: Instance-specific adapter patrí do src/ (nie do config instances/)
  - Bez postfixu "-plugin" (nepotrebný)

### Removed
- **`config/`** - Prázdny adresár (len staré odkazy v dokumentácii)
- **`vecdb/`** - Starý/nepotrebný adresár (obsahoval len prázdny index.json)
  - Reálne vector DB sú ako `vectors.db` v individual instances (napr. `instances/notes/global_notes/vectors.db`)
- **`models/`** + **`vecdb/`** - Odstránené z git tracking
  - `models/` (~50MB): Auto-downloaded ML models cache cez @xenova/transformers
  - `vecdb/`: Auto-generated, ale v skutočnosti sa nepoužíva (vectors.db sú v instances/)

### Fixed
- **Import paths** - Aktualizované po finálnom presune kidsweb:
  - `dispatcher.mjs`: `../../../instances/openwrt/kidsweb-plugin/` → `../../instances/kidsweb/`
  - `kidsweb-adapter.mjs`: `../../../src/plugins/openwrt/` → `../../plugins/openwrt/`
- **`package.json`** - Aktualizované npm scripts po presune scripts/ do src/:
  - `"start": "node scripts/run.mjs"` → `"node src/server.mjs"`
  - `"check-deps": "node scripts/check-deps.mjs"` → `"node src/scripts/check-deps.mjs"`
  - `"postinstall": "node scripts/check-deps.mjs"` → `"node src/scripts/check-deps.mjs"`
- **`src/server.mjs`** - Opravená cesta k system_prompt.md:
  - `'./config/system_prompt.md'` → `'./prompts/system_prompt.md'`
  - Opravuje chybu: "Failed to load system_prompt.md: ENOENT"

### Improvements
- **Clean Structure** - Žiadne prázdne/nepotrebné adresáre
- **Consistent Naming** - `src/instances/kidsweb/` (bez -plugin postfixu)
- **Repository Size** - models/ (~50MB) a vecdb/ už nie sú v Git

---

## [2025-10-21] - Cleanup Auto-Generated Dirs & Move Kidsweb to Instances

### Changed
- **`.gitignore`** - Pridaný `vecdb/` (auto-generovaný vector DB cache)
- **`kidsweb-adapter.mjs`** - Presunutý z `src/plugins/` do `instances/openwrt/kidsweb-plugin/`
  - Dôvod: kidsweb je instance-specific adapter, nie generic plugin
  - Generic plugin je `openwrt-adapter.mjs`, kidsweb ho len rozširuje
- **`scripts/`** - Už v `src/scripts/` (build/utility skripty patria k serveru)

### Removed
- **`models/`** - Odstránené z git tracking (auto-downloaded ML models cache)
- **`vecdb/`** - Odstránené z git tracking (auto-generated vector DB cache)
  - Oba adresáre sa automaticky generujú pri prvom spustení

### Fixed
- **Import paths** - Aktualizované po presune kidsweb:
  - `dispatcher.mjs`: `../../plugins/kidsweb/` → `../../../instances/openwrt/kidsweb-plugin/`
  - `kidsweb-adapter.mjs`: `../openwrt/` → `../../../src/plugins/openwrt/`

### Improvements
- **Repository Size** - models/ (~50MB) a vecdb/ už nie sú v Git
- **Code Organization** - Kidsweb adapter pri svojej instance config, nie v generic plugins/
- **Separation of Concerns** - Generic plugins (openwrt, openhab, notes) oddelené od instance-specific extensions (kidsweb)

---

## [2025-10-21] - Final Documentation Cleanup & README Modernization

### Added
- **`README.md`** - Kompletne prepísaný README s odkazmi na ARCHITECTURE.md
  - Stručný prehľad projektu bez duplicity s ARCHITECTURE.md
  - Odkazy na všetky relevantné dokumentačné súbory
  - Aktualizovaná štruktúra projektu (plugin directories)
  - Quick start, Docker setup, API endpoints

### Changed
- **`ARCHITECTURE.md`** - Pridaná sekcia "Vector Search Implementation" (78 lines)
  - Vector Store komponenty
  - Embedding Service workflow
  - Konfigurácia a performance metriky
  - Best practices pre semantic search

- **`Dockerfile`** - Aktualizované pre novú štruktúru:
  - Port: 8088 → 7777
  - Pridaný `openssh-client` (pre router SSH)
  - COPY: pridané `prompts/`, `instances/`, `assistant.config.yaml`
  - CMD: `npm start` → `node src/server.mjs`

### Removed
- **`VECTOR_SEARCH_SUMMARY.md`** - Obsah integrovaný do ARCHITECTURE.md
- **`instances/openwrt/kidsweb/ssh.mjs`** - Duplicitný kód (funkcionalita v openwrt-adapter)
- **`instances/openwrt/standardweb/ssh.mjs`** - Duplicitný kód

### Improvements
- **Documentation References** - README odkazuje na ARCHITECTURE.md namiesto duplicity
- **Code Consolidation** - ssh.mjs funkcie exportované z openwrt-adapter.mjs
- **Structure Clarity** - README diagram zobrazuje nové plugin directories

---

## [2025-10-21] - Major Project Restructuring

### Added
- **`src/plugins/{plugin}/README.md`** - Dokumentácia pre každý plugin
  - `src/plugins/notes/README.md` - Kompletná API dokumentácia notes operácií
  - `src/plugins/openwrt/README.md` - Presun z README-openwrt.md
- **`prompts/system_prompt.md`** - Presun z config/system_prompt.md (logickejšie umiestnenie)
- **`instances/notes/global_notes/global_notes.md`** - Instance-specific notes instructions

### Changed
- **Plugin Structure** - Každý plugin má svoj adresár:
  - `src/plugins/notes-adapter.mjs` → `src/plugins/notes/notes-adapter.mjs`
  - `src/plugins/openhab-adapter.mjs` → `src/plugins/openhab/openhab-adapter.mjs`
  - `src/plugins/openwrt-adapter.mjs` → `src/plugins/openwrt/openwrt-adapter.mjs`
  - `src/plugins/kidsweb-adapter.mjs` → `src/plugins/kidsweb/kidsweb-adapter.mjs`

- **Documentation Reorganization:**
  - `FINAL_ARCHITECTURE.md` → `ARCHITECTURE.md` (better naming)
  - `prompts/global-notes.md` → `instances/notes/global_notes/global_notes.md`
  - `config/system_prompt.md` → `prompts/system_prompt.md`
  
- **Import Paths Updated:**
  - `src/core/exec/dispatcher.mjs` - Všetky import paths na nové plugin štruktúry
  - `src/plugins/kidsweb/kidsweb-adapter.mjs` - Import openwrt adapteru
  - `prompts/domains/my-intranet.md` - Odkazy na global_notes.md

- **`.gitignore`** - Pridaný `vecdb/` (auto-generated vector DB cache)

### Removed
- **`REFACTORING_SUMMARY.md`** - Obsolete, history je v CHANGELOG.md
- **`instances/notes/notes_backup_.tar.gz`** - Starý backup (764 KB, z 16.10.2025)
- **Root-level plugin files** - Presunuté do subdirectories

### Improvements
- **Separation of Concerns** - Plugin-specific docs v plugin adresároch
- **Maintainability** - Jasná štruktúra: každý plugin = samostatný adresár
- **Documentation Quality** - notes plugin má 300+ riadkov API docs
- **Cleaner Root** - Menej súborov v src/plugins/

---

## [2025-10-21] - Changelog System & Documentation Consolidation

### Added
- **`CHANGELOG.md`** - Centrálny súbor pre tracking všetkých zmien
  - Format: Keep a Changelog style (Added/Changed/Fixed/Removed/Improvements)
  - Eliminuje potrebu vytvárať separátne MD súbory pre každú zmenu

### Changed
- **`.github/copilot-instructions.md`** - Pridané 2 nové Core Principles:
  - **Principle #5: Changelog Management** - Všetky zmeny do CHANGELOG.md, nie do separátnych MD súborov
  - **Principle #6: OS-Specific Command Guidelines** - Windows PowerShell vs Linux/Raspberry Pi SSH
    - ✅ Commands that work reliably
    - ❌ Commands that fail or are unreliable
    - 🎯 Recommended patterns (server restart, log monitoring, file operations)
    - 🔧 Debugging failed commands

- **`.gitignore`** - Pridaný `models/` adresár
  - ML modely sa automaticky sťahujú cez `@xenova/transformers`
  - Cache súbory (484 KB) sa nemajú gitovať
  - Prvé spustenie ich stiahne z HuggingFace Hub

### Removed
- **`CLEANUP_REPORT.md`** - Obsah presunutý do CHANGELOG.md
- **`NOTES_CENTRALIZATION.md`** - Obsah presunutý do CHANGELOG.md
- **`FINAL_VALIDATION_NOTES.md`** - Obsah presunutý do CHANGELOG.md
- **`PLUGIN_TYPE_FIX.md`** - Obsah presunutý do CHANGELOG.md
- **`instances/notes/notes_backup_.tar.gz`** - Starý backup (764 KB, z 16.10.2025), už nepotrebný

### Improvements
- **Root Directory Cleanup** - Odstránené 4 duplicitné dokumentačné MD súbory
- **Maintainability** - Jeden súbor pre tracking zmien namiesto N separátnych MD súborov
- **AI Agent Guidance** - OS-specific command guidelines eliminujú trial-and-error pri SSH príkazoch
- **Self-Correction** - Odstránený `test/DOCUMENTATION_CONSOLIDATION_SUMMARY.md` (porušoval vlastné pravidlo - zmeny patria do CHANGELOG.md)

---

## [2025-10-21] - Notes Centralization & Project Cleanup

### Added
- **`prompts/global-notes.md`** (175 riadkov) - Centrálna dokumentácia pre všetky notes operácie
  - 7 operácií: `note_set`, `note_get`, `notes_list`, `notes_search`, `notes_semantic_search`, `note_delete`, `notes_reindex_vectors`
  - Kompletné workflow príklady a konvencie kľúčov (`domain:category_identifier`)
  - Kritické pravidlá (✅ SPRÁVNE vs ❌ NESPRÁVNE)

- **`test/` directory** - Centralizované umiestnenie pre všetky test a debug skripty
  - 20+ súborov presunutých z root: `test-*.mjs`, `test-*.sh`, `test-*.py`, `debug-*.mjs`
  - Pridané do `.gitignore`

- **`.github/copilot-instructions.md`** (280 riadkov) - Kompletné inštrukcie pre AI coding agentov
  - Core Principles (4): Separation of Concerns, Language Convention, Test Scripts Organization, Code Review & Validation
  - Critical Patterns: Plugin vs Instance naming, Adapter Delegation, Instance Configuration
  - Development Workflow, Error Handling, Security Patterns

### Changed
- **`prompts/domains/my-intranet.md`** - Odstránených 70+ riadkov duplicitných notes inštrukcií
  - Pridaný odkaz na `prompts/global-notes.md`
  - Zachované len domain-specific príklady kľúčov
  - Zredukované z 192 na 155 riadkov (-19%)

- **`src/core/prompt/prompt-builder.mjs`** - Dynamické čítanie instructions_file z config.yaml
  - PRED: Hardcoded `instructions.md`
  - PO: Reads `instructions_file` from `config.yaml` with fallback
  - Fix pre plugin type mismatch bug

- **`.gitignore`** - Pridané `test/`, `*.log`, `debug-*.mjs`, `debug-*.sh`

### Fixed
- **Plugin Type Mismatch Bug** - AI volalo `plugin="openwrt"` namiesto `plugin="kidsweb"`
  - Root cause: `prompt-builder.mjs` nečítal správny instruction file
  - Solution: Dynamic instructions_file resolution z config.yaml
  - Tested: 3 successful calls with correct plugin type ✅

### Removed
- **Test/debug files from root** (20 súborov) → moved to `test/`
- **Log files from root** (4 súbory) → moved to `data/`
- **Duplicate notes documentation** from domain files

### Improvements
- **DRY Principle** - Eliminated duplicate notes instructions across domains
- **Maintainability** - API updates now require editing only 1 file (`global-notes.md`)
- **Scalability** - New domain = simple reference to global-notes.md
- **Core Principles Compliance** - 4/4 PASS (100%)

---

## [2025-10-XX] - Initial Architecture (Historical)

### Architecture
- **3-layer hierarchy**: Domains → Instances → Plugins
- **Domains**: `my-smarthome` (OpenHAB), `my-intranet` (OpenWrt/Kidsweb)
- **Plugins**: openhab-adapter, openwrt-adapter, kidsweb-adapter (extends openwrt), notes-adapter
- **Vector Search**: SQLite + OpenAI embeddings (text-embedding-3-small, 1536 dimensions)

### Core Components
- `src/server.mjs` - Express server + OpenAI orchestration (344 lines)
- `src/core/exec/dispatcher.mjs` - Route tool calls to adapters (103 lines)
- `src/core/router/domain-router.mjs` - Domain selection from user input
- `src/core/router/instance-router.mjs` - Instance routing within domain
- `src/core/prompt/prompt-builder.mjs` - System prompt assembly
- `src/core/vector/vector-store.mjs` - Vector embeddings for semantic search (208 lines)

### Documentation
- `FINAL_ARCHITECTURE.md` - Architecture deep-dive
- `PROJECT_STRUCTURE.md` - Project organization
- `REFACTORING_SUMMARY.md` - Major refactoring history
- `VECTOR_SEARCH_SUMMARY.md` - Vector search implementation details

---

## Format Notes

### Entry Structure
```markdown
## [YYYY-MM-DD] - Title

### Added
- New features, files, functionality

### Changed  
- Modifications to existing features

### Fixed
- Bug fixes

### Removed
- Deleted features, deprecated code

### Improvements
- Performance, code quality, architecture
```

### Guidelines
- **One entry per significant change** - Don't create separate MD files for each change
- **Use semantic versioning** for releases (when applicable)
- **Link to detailed docs** if needed (e.g., FINAL_ARCHITECTURE.md)
- **Keep descriptions concise** - focus on WHAT changed and WHY
- **Include file paths** for clarity
- **Mention breaking changes** explicitly
