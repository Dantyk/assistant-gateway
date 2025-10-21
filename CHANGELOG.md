# Changelog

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
