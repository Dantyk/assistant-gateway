# Assistant Gateway - AI Coding Agent Instructions

## Core Principles

### 1. Separation of Concerns
**CRITICAL:** Components must be separated and handle ONLY their own responsibilities.
- **Plugins** = Technology adapters (HOW to communicate)
- **Instances** = Concrete configurations (WHAT specific devices/locations)
- **Domains** = Conversational topics (ABOUT WHAT we're talking)
- **Adapters** = Each adapter handles its specific operations, delegates generic ones

**Never mix responsibilities:**
- ❌ Don't put kidsweb-specific operations in openwrt-adapter
- ❌ Don't hardcode instance-specific logic in generic plugins
- ✅ Use delegation pattern for shared functionality
- ✅ Export/import helpers for code reuse

### 2. Language Convention
**ALWAYS respond in the same language as the user's question/request.**
- User writes in Slovak → respond in Slovak
- User writes in English → respond in English
- User writes in Czech → respond in Czech
- This applies to: code comments, commit messages, documentation, and all responses

### 3. Test Scripts Organization
**Test scripts MUST NOT be committed to GitHub in project root.**
- ✅ Create `test/` directory for all test scripts
- ✅ Add `test/` to `.gitignore`
- ❌ Don't commit `test-*.mjs`, `test-*.sh`, `test-*.py` to root
- Use test scripts locally for development only

### 4. Code Review and Validation
**After ANY code change, actively validate Core Principles:**
1. **Separation of Concerns** - Check if components mix responsibilities
2. **Language Convention** - Verify comments/docs match user's language
3. **Test Scripts** - Ensure they're in `test/` directory

**When user requests full project check:**
- Scan entire codebase for principle violations
- Generate report with specific violations and locations
- Propose cleanup strategy with step-by-step fixes

**After updating these instructions:**
- Immediately run full project validation
- Report all violations found
- Suggest remediation plan

### 5. Changelog Management
**ALL significant changes MUST be documented in CHANGELOG.md, NOT in separate MD files.**
- ✅ Add entry to `CHANGELOG.md` with date, category (Added/Changed/Fixed/Removed)
- ✅ Keep entries concise - focus on WHAT changed and WHY
- ✅ Reference detailed docs if needed (e.g., link to FINAL_ARCHITECTURE.md)
- ❌ Don't create `CLEANUP_REPORT.md`, `NOTES_CENTRALIZATION.md`, `FINAL_VALIDATION_NOTES.md`
- ❌ Don't describe every minor change in separate files

**Format:**
```markdown
## [YYYY-MM-DD] - Title

### Added
- New features, files

### Changed
- Modified functionality

### Fixed
- Bug fixes

### Removed
- Deleted code
```

**When to use separate MD files:**
- ✅ Architecture documentation (`FINAL_ARCHITECTURE.md`)
- ✅ Project structure overview (`PROJECT_STRUCTURE.md`)
- ✅ Long-term reference docs
- ❌ Change reports - use CHANGELOG.md instead

### 6. OS-Specific Command Guidelines
**Windows PowerShell vs Linux/Raspberry Pi SSH - Know the differences to avoid trial-and-error.**

#### ✅ Commands that work RELIABLY:

**Windows PowerShell:**
- File operations: `Get-Content`, `Copy-Item`, `Move-Item`, `Remove-Item`
- Example: `Get-Content "\\192.168.1.195\pi\assistant-gateway\data\server.log" -Tail 20`
- Network share access: `\\192.168.1.195\pi\path` (UNC paths)
- SSH with simple commands: `ssh pi@192.168.1.195 "single-line-command"`

**Linux/Raspberry Pi (via SSH):**
- Direct SSH execution: `ssh pi@192.168.1.195 'cd ~/assistant-gateway && node src/server.mjs'`
- Background processes: Use `nohup ... &` with redirection
- File operations: Standard Unix commands (`cat`, `tail`, `grep`, `mv`, `rm`)

#### ❌ Commands that FAIL or are UNRELIABLE:

**Windows PowerShell:**
- Multi-line SSH commands with complex quoting
- SSH with mixed quotes (single + double): `ssh user@host "bash -c 'command'"`
  - **Problem:** PowerShell mangling quotes
  - **Solution:** Use simple single-line commands OR direct file access via UNC path
- Background process management via SSH
  - **Problem:** `nohup ... &` doesn't work reliably from PowerShell
  - **Solution:** Use direct file write + background execution pattern

**Linux/Raspberry Pi:**
- Windows-specific commands (`Get-Content`, `Copy-Item`) - obviously won't work

#### 🎯 Recommended Patterns:

**Server restart from Windows:**
```powershell
# ❌ DON'T: Complex SSH command with nested quotes
ssh pi@192.168.1.195 "bash -c 'nohup node src/server.mjs > log 2>&1 &'"

# ✅ DO: Simple SSH kill + file write + background start
ssh pi@192.168.1.195 "pkill -f 'node.*server.mjs' || true"
ssh pi@192.168.1.195 "cd ~/assistant-gateway && nohup node src/server.mjs > data/server.log 2>&1 &"
```

**Log monitoring from Windows:**
```powershell
# ✅ PREFERRED: Direct UNC path access (fastest, no SSH overhead)
Get-Content "\\192.168.1.195\pi\assistant-gateway\data\server.log" -Tail 20 -Wait

# ✅ ALTERNATIVE: Simple SSH
ssh pi@192.168.1.195 "tail -f ~/assistant-gateway/data/server.log"
```

**File operations from Windows:**
```powershell
# ✅ PREFERRED: Direct UNC path (when available)
Copy-Item "\\192.168.1.195\pi\assistant-gateway\file.txt" "C:\local\path"

# ✅ ALTERNATIVE: SSH with simple command
ssh pi@192.168.1.195 "cat ~/assistant-gateway/file.txt"
```

#### 🔧 Debugging Failed Commands:

**If SSH command fails with exit code 1:**
1. Check if it contains nested quotes (single inside double or vice versa)
2. Simplify to single-line command without bash -c wrapper
3. Try executing directly on Raspberry Pi to verify command syntax
4. Consider using UNC path access instead of SSH

**If background process doesn't start:**
1. Don't try complex SSH + nohup from PowerShell
2. Use separate SSH calls: kill → start background
3. Verify process started: `ssh pi@192.168.1.195 "pgrep -f node.*server.mjs"`

## Architecture Overview

This is an **AI-first home automation gateway** built on Node.js that routes natural language commands to smart home devices, routers, and knowledge bases via OpenAI Chat Completions with tool calling.

**Critical 3-layer hierarchy:**
1. **Domains** (`prompts/domains/`) - Conversational topics (e.g., "my-smarthome", "my-intranet")
2. **Instances** (`instances/{plugin_type}/{instance_id}/`) - Concrete configurations (e.g., "oh_home", "kidsweb")
3. **Plugins** (`src/plugins/`) - Generic technology adapters (e.g., openhab, openwrt, notes)
   - **Exception:** Instance-specific adapters live in `src/instances/{id}/` (e.g., `kidsweb`)

**Key insight:** One domain can combine multiple instances of different plugin types. Example:
- Domain `my-smarthome` → instances `oh_home` + `oh_cabin` (both openhab plugin)
- Domain `my-intranet` → instances `kidsweb` + `standardweb` (kidsweb extends openwrt)

**Generic vs Instance-Specific Adapters:**
- **Generic plugins** (`src/plugins/`) - Technology adapters usable by multiple instances
  - Examples: `openhab`, `openwrt`, `notes`
- **Instance-specific adapters** (`src/instances/{id}/`) - Extensions for single instance
  - Example: `kidsweb` (extends openwrt, only used by kidsweb instance)

## Critical Patterns

### Plugin vs Instance Naming
**ALWAYS use the `driver` field from instance config, NOT the plugin type:**
- Instance `kidsweb` has `driver: kidsweb` → use plugin="kidsweb" in tool calls
- Instance `standardweb` has `driver: openwrt` → use plugin="openwrt" in tool calls
- Check `instances/{type}/{name}/config.yaml` for `driver:` field
- If missing, falls back to plugin type from `assistant.config.yaml`

**Common error:** AI calling `plugin="openwrt"` when it should be `plugin="kidsweb"` for kidsweb instance.

### Adapter Delegation Pattern
Specialized adapters extend generic ones:
```javascript
// kidsweb-adapter.mjs extends openwrt-adapter.mjs
import { handle as handleOpenWrt, getSSH, runSSH } from './openwrt-adapter.mjs';

// Handle kidsweb-specific ops (kids_*, quota_*, web_*, net_*)
if (op === 'kids_report') { /* ... */ }

// Delegate generic OpenWrt ops (uci_*, opkg_*, system_info)
return handleOpenWrt(ctx);
```

**When creating new specialized adapters:**
1. Import base adapter's `handle`, `getSSH`, `runSSH` functions
2. Handle specific operations first
3. Delegate to base adapter for generic operations
4. Add to `ADAPTERS` registry in `src/core/exec/dispatcher.mjs`

### Instance Configuration Convention
**NEW STRUCTURE (after 2025-10-21 refactoring):**
- **Prompts:** `prompts/instances/{instance_id}.md` - AI instructions
- **Configs:** `config/instances/{instance_id}.yaml` - Technical settings
- **Data:** `data/instances/` - Runtime databases (notes.db, vectors.db)
- **Secrets:** `secrets/instances/` - SSH keys, credentials

**Config structure:**
```yaml
driver: kidsweb                    # Plugin/adapter to use
connection:                         # Protocol-specific (ssh, http, etc.)
  ssh: { host, user, key_path: "./secrets/instances/kidsweb_ssh_key" }
  http: { base_url, timeout_ms }
semantic:
  provider: "openai"                # or "local"
  embedding_model: "text-embedding-3-small"
ops:                                # Operation whitelist
  get: { op_name: { args: {...} } }
  set: { op_name: { args: {...} } }
```

**CRITICAL:** After refactoring:
- Instructions are read from `prompts/instances/{instance_id}.md` (fixed path)
- Configs are read from `config/instances/{instance_id}.yaml`
- No more `instructions_file` field in config.yaml (removed complexity)
- Data files (notes.db, vectors.db) resolved to `data/instances/`
- SSH keys resolved to `secrets/instances/{instance_id}_ssh_key`

### Vector Search Integration
Notes plugin supports semantic search via SQLite + OpenAI embeddings:
```yaml
# instances/notes/global_notes/config.yaml
vector_search:
  enabled: true
  dimension: 1536                   # text-embedding-3-small
  min_score: 0.5
```

**Auto-embedding workflow:**
1. `note_set` → generates embedding → stores in `vectors.db`
2. `note_delete` → deletes embedding
3. `notes_semantic_search` → uses cosine similarity when `enabled: true`
4. `notes_reindex_vectors` → bulk regenerate all embeddings

**Implementation:** `src/core/vector/vector-store.mjs` (208 lines)

## Development Workflow

### Running the Server
```bash
# Development (Raspberry Pi)
ssh pi@192.168.1.195 "cd ~/assistant-gateway && node src/server.mjs"

# Production (background with logging)
ssh pi@192.168.1.195 "cd ~/assistant-gateway && nohup node src/server.mjs > server.log 2>&1 &"

# Restart server
ssh pi@192.168.1.195 "pkill -f 'node.*server.mjs'; sleep 2; cd ~/assistant-gateway && nohup node src/server.mjs > server.log 2>&1 &"
```

### Testing
```bash
# Test HTTP operations
python3 test-api.py

# Test vector search
node test-vector-search.mjs

# Test specific adapter
bash test-kidsweb-adapter.sh

# Test single command
node test-single-command.mjs
```

### SSH Operations (OpenWrt)
**Reliable SSH command pattern:**
```bash
ssh -o BatchMode=yes \
    -o ConnectTimeout=5 \
    -o StrictHostKeyChecking=no \
    -o UserKnownHostsFile=/dev/null \
    -i <key_path> \
    root@<host> '<command>'
```

**Exported utilities from openwrt-adapter.mjs:**
```javascript
export function getSSH(instanceConfig, instancePath) { /* builds SSH config */ }
export async function runSSH({ host, user, keyPath, timeout }, cmd) { /* executes SSH */ }
```

### Error Handling Conventions
**HTTP errors - ALWAYS include full context:**
```javascript
throw new Error(`HTTP ${method} ${fullUrl} failed: ${res.status} ${res.statusText}`);
```

**SSH errors - User-friendly messages:**
- ❌ Don't show: "ECONNREFUSED", "BatchMode", technical stack traces
- ✅ Do show: "Router nie je dostupný", "Čakanie na router vypršalo"

**Validation errors - Include hints:**
```javascript
return { 
  ok: false, 
  error: `operation not allowed: ${op}`,
  hint: `Available: ${allowed.join(', ')}`
};
```

## File Organization

### Key Entry Points
- `src/server.mjs` - Express server + OpenAI orchestration (344 lines)
- `src/core/exec/dispatcher.mjs` - Route tool calls to adapters (103 lines)
- `src/core/router/domain-router.mjs` - Pick domains from user input
- `src/core/router/instance-router.mjs` - Pick instances within domain
- `src/core/prompt/prompt-builder.mjs` - Assemble system prompt from markdown files

### Configuration Files
- `assistant.config.yaml` - Global: domains, plugins, server settings
- `instances/{type}/{id}/config.yaml` - Per-instance: connection, ops, semantic
- `instances/{type}/{id}/{id}.md` - Per-instance AI instructions
- `prompts/domains/{domain}.md` - Domain-level AI instructions

### Adapter Patterns
```
src/plugins/                         # Generic plugins
├── openhab/
│   └── openhab-adapter.mjs         # OpenHAB REST API
├── openwrt/
│   └── openwrt-adapter.mjs         # Generic OpenWrt SSH (base)
└── notes/
    └── notes-adapter.mjs           # SQLite notes + vector search

src/instances/                       # Instance-specific adapters
└── kidsweb/
    └── kidsweb-adapter.mjs         # Extends openwrt-adapter
```

## Common Tasks

### Adding a New Operation to Existing Adapter
1. Add handler in `src/plugins/{plugin}/{adapter}.mjs`
2. Update `instances/{type}/{id}/config.yaml` ops section
3. Document in `instances/{type}/{id}/{id}.md`
4. Test with appropriate test script

### Creating a New Specialized Adapter
1. Create `src/instances/{id}/{name}-adapter.mjs` (for instance-specific)
   OR `src/plugins/{name}/{name}-adapter.mjs` (for generic reusable plugin)
2. Import base adapter: `import { handle as handleBase, ... } from '../../plugins/base/base-adapter.mjs'`
3. Implement specific operations, delegate generic ones
4. Register in `dispatcher.mjs` ADAPTERS object
5. Update instances to use `driver: {name}`
6. Create test script in `test/`

### Updating AI Instructions
**3-level instruction hierarchy (all concatenated into system prompt):**
1. **Domain instructions** (`prompts/domains/{domain}.md`) - Broad conversational context
2. **Instance instructions** (`instances/{type}/{id}/{id}.md`) - Specific operations and examples
3. **Plugin Info section** in instance instructions - Explicit tool call syntax:
```markdown
## Plugin Info
- **Plugin typ**: `kidsweb`
- **Instance ID**: `kidsweb`
- **Volanie**: `call_tool(plugin="kidsweb", instance="kidsweb", op="...", args={...})`
```

### Debugging AI Tool Calls
**Server logs show call details:**
```
🎯 [ORCHESTRATE] User input: "aktualizuj zoznam dostupnych balikov"
🔧 [TOOL CALLS] AI made 1 tool call(s):
  📞 call_tool(plugin="openwrt", instance="kidsweb", op="update_packages", args={})
  ❌ Result: ERROR - plugin mismatch: expected kidsweb, got openwrt
```

**Common fixes:**
1. Check instance `config.yaml` for correct `driver:` field
2. Verify Plugin Info section in `{instance_id}.md` has correct plugin name
3. Confirm operation is in `ops.get` or `ops.set` whitelist

## Environment Variables
```bash
# Required
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4o-mini

# OpenHAB instances
OPENHAB_HOME_TOKEN=...
OPENHAB_HOME_BASE_URL=http://192.168.x.x:8080
OPENHAB_CABIN_TOKEN=...
OPENHAB_CABIN_BASE_URL=http://10.10.x.x:8080

# OpenWrt
OPENWRT_HOST=192.168.1.233

# Server
PORT=7777
```

## Security Patterns

### Operations Requiring Confirmation
**ALWAYS prompt user before executing:**
- `uci_set` - Changes router config
- `opkg_install` - Installs packages
- `kids_block` / `kids_unblock` - Network blocking
- `net_block` / `net_unblock` - IP blocking (192.168.40.x only)
- `quota_reset` - Resets time quotas
- `web_compact` - Deletes old data

### IP Validation
```javascript
// kidsweb-adapter.mjs specific validation
function ipAllowed(ip) {
  return /^192\.168\.40\.\d{1,3}$/.test(ip);
}
```

## Performance Notes
- HTTP operations: ~100-300ms
- SSH operations: ~500-1000ms (SSH overhead)
- Vector search: ~730ms for reindexing 3 notes
- OpenAI embedding API: Adds latency but reliable

## References
- Architecture deep-dive: `FINAL_ARCHITECTURE.md`
- Recent refactoring: `REFACTORING_SUMMARY.md`
- Vector search details: `VECTOR_SEARCH_SUMMARY.md`
- Project structure: `PROJECT_STRUCTURE.md`
- Generic OpenWrt patterns: `src/plugins/openwrt-adapter.md`
