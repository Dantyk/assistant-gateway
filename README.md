# Assistant Gateway

Jednoduchý **domáci AI asistent** (Node.js) s jednotným REST rozhraním, ktorý:
- prijíma prirodzené dopyty,
- cez **OpenAI Chat Completions + tool calling** rozhodne, _čo_ treba spraviť,
- zavolá príslušný **plugin/adapter** pre danú inštanciu,
- spojí výsledky do prehľadnej odpovede a vráti ich web klientovi (PWA).

---

## ✨ Hlavné vlastnosti

- **Profiles** (`intranet`, `smarthome`) - User context and preferred instances
- **Instance** (`oh_home`, `kidsweb`) - Konkrétne konfigurácie pre pluginy  
- **Pluginy** (`openhab`, `openwrt`, `notes`) - Technologické adaptery  
- **Notes** (SQLite) - Znalostná DB s vector search (embeddings)  
- **PWA klient** - Web interface s TTS a hlasovým vstupom

**📖 Detailná architektúra:** [`ARCHITECTURE.md`](./ARCHITECTURE.md)  
**📁 Štruktúra projektu:** [`PROJECT_STRUCTURE.md`](./PROJECT_STRUCTURE.md)

---

## 🚀 Quick Start

```bash
# Clone
git clone https://github.com/Dantyk/assistant-gateway
cd assistant-gateway

# Environment
cp .env.example .env
# Edit .env - add OPENAI_API_KEY

# Install & Run
npm install
npm start
```

Server beží na: **http://localhost:7777**  
Web klient: **http://localhost:7777/assistant/**

**CI enforces safe planner thresholds** (auto_execute_min >= 0.70, delta_min >= 0.10) to prevent accidental execution.

---

## 📁 Configuration Split

Configuration is organized into 3 files for better separation of concerns:

- **`config/assistant.yaml`** - Domain logic (adapters, profiles, planner configuration)
- **`config/security.yaml`** - Security policies (ABAC rules, ACL roles, per-role rate limits)
- **`config/runtime.yaml`** - Runtime settings (workers, circuit breaker, server, memory, telemetry)

**Backward compatibility:** Single-file mode (`assistant.yaml` only) still works with warnings.

**Validation:**
- Configuration is validated on startup using JSON Schema (AJV)
- Server exits immediately on schema errors (fail-fast)
- Run `npm run validate:config` to validate all configs without starting server

**SSH security (host-key pinning):**
- Production instances **must** set `known_hosts_file` in SSH config
- Generate with: `ssh-keyscan <host> > config/instances/<instance>/known_hosts`
- Never use `insecure_hostkey: true` in production (MITM risk)

> **Poznámka k `models/` adresáru:**  
> Pri prvom spustení sa ML modely (napr. `all-MiniLM-L6-v2`) **automaticky stiahnu** z HuggingFace Hub cez `@xenova/transformers`. Adresár `models/` slúži ako cache a **nie je súčasťou Git repozitára**.

---

## 🔑 Environment Variables

```ini
# OpenAI (required)
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4o-mini

# OpenHAB instances (optional)
OPENHAB_HOME_TOKEN=...
OPENHAB_HOME_BASE_URL=http://192.168.x.x:8080
OPENHAB_CABIN_TOKEN=...
OPENHAB_CABIN_BASE_URL=http://10.10.x.x:8080

# OpenWrt (optional)
OPENWRT_HOST=192.168.1.233

# Server
PORT=7777
```

### Tracing (OpenTelemetry)

Enable distributed tracing to monitor request flows:

```ini
# OpenTelemetry (optional)
OTEL_ENABLED=true
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://tempo:4318/v1/traces
```

Spans created:
- `dispatch` - Tool call dispatch
- `plan` - Route planning
- `worker.submit` - Worker submission
- `worker.op` - Adapter operation in worker

---

## 📁 Project Structure

```
src/
  server.mjs                   # HTTP server + OpenAI orchestration
  core/                        # Core services (planner, dispatcher)
  plugins/                     # Technology adapters
    notes/                     # SQLite notes + vector search
    openhab/                   # OpenHAB REST API
    openwrt/                   # Generic OpenWrt SSH
  instances/                   # Instance-specific code (extends plugins)
    kidsweb/                   # Specialized OpenWrt adapter

config/
  instances/                   # Instance configurations (YAML)
    global_notes.yaml
    oh_home.yaml, oh_cabin.yaml
    kidsweb.yaml, standardweb.yaml
  profiles/                    # User profile configurations
  users.yaml                   # User-to-role mappings

prompts/                       # AI instructions
  system_prompt.md
  profiles/                    # Profile-specific instructions

public/                        # PWA client
```

**📄 Full structure:** [`PROJECT_STRUCTURE.md`](./PROJECT_STRUCTURE.md)

---

## 🛡️ Resilience

### Circuit Breaker

Automatic failure protection with exponential backoff:

```yaml
workers:
  breaker:
    threshold: 5        # failures before circuit opens
    baseOpenMs: 5000    # initial open duration (exponential backoff)
```

Circuit opens after `threshold` consecutive failures. Open duration doubles with each additional failure (capped at 32x base).

---

## 🔒 Authorization Model

**Enforcement Point:** `dispatcher.mjs` performs ABAC policy checks **before** execution.

**Evaluation Logic (DENY > ALLOW > default-deny):**

1. **DENY rules win:** If ANY matching rule has `deny: true` → request is rejected
2. **ALLOW rules:** If ANY matching rule has `allow: true`:
   - If rule has `require_confirm: true` and request lacks `confirmed: true` → return `need_confirm` error
   - Otherwise → request is allowed
3. **Default deny:** If no rules match → request is denied

**Policy Matching:** A rule "matches" only if ALL specified attributes match (role ∈ roles, capability matches glob, IP in CIDR, time in window).

**Confirmation Flow:**
```yaml
policies:
  - allow: true
    roles: ["admin"]
    capabilities: ["wifi.set", "firewall.*"]
    require_confirm: true  # Forces UI confirmation dialog
```

Client must retry with `confirmed: true`:
```json
{"action": "execute", "capability": "wifi.set", "args": {...}, "confirmed": true}
```

**Metrics:** 
- `assistant_policy_denied_total{role,capability,reason}`
- `assistant_need_confirm_total{role,capability}`

### Two-Step Confirmation Flow

Risky operations marked with `require_confirm: true` in ABAC policies trigger a two-step confirmation flow.

#### Method 1: Convenience Endpoint (Recommended)

**Step 1: Initial request** → Receive 409 with `requestId`:
```bash
curl -X POST http://localhost:7777/api/command \
  -H "Content-Type: application/json" \
  -d '{"input": "zmeň heslo na wifi"}'
```

**Response (HTTP 409 Conflict):**
```json
{
  "ok": false,
  "need_confirm": true,
  "capability": "openwrt.wifi.password",
  "requestId": "550e8400-e29b-41d4-a716-446655440000",
  "reason": "need_confirm",
  "message": "Action requires user confirmation: openwrt.wifi.password"
}
```

**Step 2: Confirm via dedicated endpoint:**
```bash
curl -X POST http://localhost:7777/api/assistant/confirm \
  -H "Content-Type: application/json" \
  -d '{"requestId": "550e8400-e29b-41d4-a716-446655440000"}'
```

**Response (HTTP 200 OK):**
```json
{
  "ok": true,
  "status": "completed",
  "capability": "openwrt.wifi.password",
  "result": { "success": true }
}
```

**Benefits:**
- ✅ **Simpler client code** – just POST the `requestId`
- ✅ **No need to store original input** – server caches it (2-minute TTL)
- ✅ **Security built-in** – args sanitized, actor verified, no secrets stored

#### Method 2: Manual Re-POST with `confirmed` flag

**Step 1: Initial request** → Receive 409:
```bash
curl -X POST http://localhost:7777/api/command \
  -H "Content-Type: application/json" \
  -d '{"input": "zmeň heslo na wifi"}'
```

**Step 2: Retry same request with `confirmed: true`:**
```bash
curl -X POST http://localhost:7777/api/command \
  -H "Content-Type: application/json" \
  -d '{"input": "zmeň heslo na wifi", "confirmed": true}'
```

**When to use:** Legacy clients, or when you need to modify the request before confirming.

#### UI Implementation (Method 1)

```javascript
// 1. Initial request
const resp1 = await fetch('/api/command', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({input: userInput})
});

// 2. Handle 409 → show dialog → confirm
if (resp1.status === 409) {
  const {capability, message, requestId} = await resp1.json();
  
  if (confirm(`${message}\n\nConfirm action?`)) {
    const resp2 = await fetch('/api/assistant/confirm', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({requestId})
    });
    
    if (resp2.status === 404) {
      alert('Confirmation expired (2min TTL). Please retry.');
    } else if (resp2.ok) {
      const result = await resp2.json();
      console.log('Success:', result);
    }
  }
}
```

#### Security Considerations

**Pending Cache (Method 1):**
- **TTL:** 2 minutes (hardcoded, requests expire automatically)
- **Sanitization:** Sensitive args (`password`, `secret`, `token`, etc.) are redacted as `[REDACTED]`
- **Actor binding:** `requestId` is tied to the actor who initiated it; different user → 403
- **No secrets stored:** Original sensitive values are NOT cached; only metadata + sanitized args
- **Garbage collection:** Expired entries auto-removed every 30 seconds

**Best practices:**
- Never pass raw passwords in `args` if you can avoid it (use indirect references like "rotate to stored value")
- Method 1 is safer than Method 2 (client doesn't hold sensitive data during confirmation)

---

## 🔤 Capability Naming Convention

**Target format:** `plugin.resource.action`

All capability identifiers should follow this 3-part dotted naming scheme:
- **plugin**: Plugin/adapter name (e.g., `openhab`, `openwrt`, `notes`)
- **resource**: Resource type (e.g., `lights`, `wifi`, `note`)
- **action**: Operation (e.g., `get`, `set`, `list`, `delete`)

**Examples:**
- ✅ `openhab.lights.set`
- ✅ `openwrt.wifi.password`
- ✅ `notes.note.search`
- ❌ `lights.set` (missing plugin)
- ❌ `wifi_password` (underscores, missing structure)
- ❌ `net_list` (underscores instead of dots)

### Normalization Workflow

**1. Find non-standard capabilities:**
```bash
npm run caps:find
```
This scans the repository and generates `tmp/capability-report.json` with all capability-like strings found in code, configs, and manifests.

**2. Create mapping file:**

Create `capability-map.json` in project root:
```json
{
  "wifi.password": "openwrt.wifi.password",
  "lights.set": "openhab.lights.set",
  "net_list": "openwrt.network.list",
  "note_search": "notes.note.search"
}
```

**3. Preview changes (dry-run):**
```bash
npm run caps:apply
```

**4. Apply changes:**
```bash
npm run caps:apply -- --apply
```

**5. Manual updates required:**

After running `caps:apply`, you **must** also update:
- **`config/security.yaml`** - ABAC policies (capabilities arrays, glob patterns)
- **Plugin manifests** - `plugin.manifest.json` (capabilities[].name)
- **ACL role configs** - If using capability-based ACLs
- **Test fixtures** - Mock data with hardcoded capabilities

**ESLint guard:** The linter warns on string literals that look like capabilities but don't match `plugin.resource.action` format. Run `npm run lint` after normalization to catch stragglers.

---

## 🏗️ Architecture

**2-layer hierarchy:**
1. **Instances** → Concrete configurations (e.g., "oh_home", "kidsweb")
2. **Plugins** → Technology adapters (e.g., "openhab", "openwrt", "notes")

**Profiles** provide user-specific context and preferred instances for routing.

**Example:**
```yaml
Instances:
  ├─ oh_home (plugin: openhab)
  ├─ oh_cabin (plugin: openhab)
  ├─ kidsweb (plugin: kidsweb - extends openwrt)
  └─ global_notes (plugin: notes)

Profiles:
  ├─ intranet (prefers: kidsweb, standardweb)
  └─ smarthome (prefers: oh_home, oh_cabin)
```

**📖 Detailed architecture:** [`ARCHITECTURE.md`](./ARCHITECTURE.md)

---

## 🔧 Configuration

### Main Config (`config/assistant.yaml`)

```yaml
instances:
  global_notes:
    driver: notes
    config: ./instances/global_notes.yaml
  
  oh_home:
    driver: openhab
    config: ./instances/oh_home.yaml
  
  kidsweb:
    driver: kidsweb  # Specialized adapter (extends openwrt)
    config: ./instances/kidsweb.yaml

profiles:
  intranet:
    config: ./profiles/intranet.yaml
  smarthome:
    config: ./profiles/smarthome.yaml
```

### Instance Config (e.g., `config/instances/oh_home.yaml`)

```yaml
driver: openhab  # or openwrt, kidsweb, notes
instructions_file: "prompts/instances/oh_home.md"
connection:
  http:
    base_url: "${OPENHAB_HOME_BASE_URL}"
    token: "${OPENHAB_HOME_TOKEN}"
semantic:
  provider: "local"  # or "openai"
  embedding_model: "all-MiniLM-L6-v2"
ops:
  get:
    items_list: { args: {} }
    item_get: { args: { item: "string" } }
  set:
    item_set: { args: { item: "string", value: "string" } }
```

---

## 🐳 Docker

```bash
# Build
docker build -t assistant-gateway .

# Run
docker run -d \
  -p 7777:7777 \
  -v $(pwd)/data:/app/data \
  -v $(pwd)/instances:/app/instances \
  --env-file .env \
  --name assistant-gateway \
  assistant-gateway
```

---

## 📚 Documentation

- **[ARCHITECTURE.md](./ARCHITECTURE.md)** - Detailed architecture (domains, instances, plugins, vector search)
- **[PROJECT_STRUCTURE.md](./PROJECT_STRUCTURE.md)** - Complete file structure
- **[CHANGELOG.md](./CHANGELOG.md)** - Version history and changes
- **[src/plugins/notes/README.md](./src/plugins/notes/README.md)** - Notes API documentation
- **[src/plugins/openwrt/README.md](./src/plugins/openwrt/README.md)** - OpenWrt adapter guide

---

## 🔌 API Endpoints

### Chat Completions
```bash
POST /v1/chat/completions
Content-Type: application/json

{
  "messages": [
    {"role": "user", "content": "zapni svetlo v obývačke"}
  ],
  "stream": false
}
```

### PWA Client
- **GET** `/assistant/` - Web interface

---

Note: `POST /api/assistant` is an alias of `POST /api/command` for the main assistant endpoint.

## 🔊 TTS Audio Hints

Server automaticky optimalizuje text pre **Text-to-Speech** výstup:

- **IP adresy**: Číta iba posledný oktet (napr. `192.168.40.188` → "koncovka 188")
- **MAC adresy**: Úplne odstránené z hlasového výstupu
- **Markdown**: Automaticky odstránený (`**bold**`, `[links]()`, atď.)
- **Technické skratky**: Slovenská výslovnosť (WiFi → vífaj, SSID → esíde)
- **Konfigurovateľné**: Vlastné nahradenia cez `config/tts.yaml`

### Konfigurácia

**`config/assistant.yaml`:**
```yaml
tts: "config/tts.yaml"
```

**`config/tts.yaml`:**
```yaml
ip_mode: "last"   # "last" (posledný oktet), "full" (celá IP), "mute" (text "IP adresa")
mac_mode: "mute"  # "mute" (odstráň), "hint" (posledné 2 bajty)
ssml: false       # SSML značky (pre pokročilé TTS enginy)
replacements:     # Vlastné výslovnosti
  OpenWrt: "openvert"
  Router: "rúter"
```

### API Response

Server vracia 2 verzie textu:
```json
{
  "status": "completed",
  "reply": "**Eggman** - IP: 192.168.40.188 - MAC: e2:01:11:77:c5:78",
  "tts": "Eggman - IP: koncovka 188"
}
```

- `reply` - Originálny text pre zobrazenie (s formátovaním)
- `tts` - Optimalizovaná verzia pre hlasový výstup

---

## 🛠️ Development

### Initial Setup

```bash
# Install dependencies
npm install

# Copy user config template
cp config/users.example.yaml config/users.yaml
# Edit config/users.yaml with your real IP addresses and user mappings

# Run server
npm start

# Run with custom port
PORT=8088 npm start
```

### Testing

```bash
# Test instance configuration
node test/test-single-command.mjs

# Validate configuration
npm run validate:config

# Run security tests
node --test test/openwrt-security.test.mjs
```

---

## 🔐 Security & Operations

### CORS Configuration

By default, the server allows **only same-origin** and `http://localhost:7777`.  
To allow additional origins, configure in `config/assistant.yaml`:

```yaml
server:
  cors_allow_origins:
    - http://localhost:7777
    - http://192.168.1.100:3000
    - https://assistant.example.com
```

**Security:** Unauthorized origins are blocked with detailed error logs for debugging.

### OpenWrt Adapter Security

The OpenWrt adapter protects against **command injection** via:

1. **SAFE() validator** - Only allows `[a-zA-Z0-9._-]` in identifiers (UCI paths, service names, packages)
2. **Base64 encoding** - Values are base64-encoded before passing to shell
3. **sh() escaper** - Properly escapes single quotes for shell safety

**SSH Security:**
- **Strict host key checking** enabled by default (prevents MITM attacks)
- Configurable `known_hosts_file` for host verification
- Insecure mode available only for dev/test (logs warning)

Example secure SSH config:

```yaml
# config/instances/kidsweb.yaml
connection:
  ssh:
    host: 192.168.1.1
    user: root
    key_path: ../../secrets/instances/kidsweb_ssh_key_new
    known_hosts_file: ../../secrets/instances/known_hosts
    timeout_ms: 30000
    # insecure_hostkey: false  # Default - don't set in production
```

### Vector Database Dimension Guard

The vector store validates that embedding dimensions match on init.  
If stored dimension ≠ configured dimension → throws error with remediation steps:

1. Delete DB and reindex: `rm data/vectors.db && restart server`
2. Run reindex via API: `POST /api/assistant { "input": "reindex vectors" }`
3. Update config to match stored dimension

**Prevents:** Silent data corruption from model changes (e.g., 384D → 1536D).

### Configuration Validation

Validate config against JSON schema before deployment:

```bash
npm run validate:config
```

Uses **AJV 8.x** in strict mode. CI/CD runs this automatically on config changes (`.github/workflows/config-validate.yml`).

### Port Configuration

Application uses port **7777** by default:
- `.env.example` → `PORT=7777` (change as needed)
- `Dockerfile` → `EXPOSE 7777`
- `compose.yaml` → `7777:7777` (Docker mapping)
- Default code fallback → `7777`
- README examples → `http://localhost:7777`

### API Key Authentication (Optional)

Protect API endpoints with an optional API key:

```yaml
# config/assistant.yaml
server:
  api_key: "your-secret-key-here"  # Optional, only enforced when set
```

When configured, clients must include the header:
```bash
curl -H "x-api-key: your-secret-key-here" http://localhost:7777/api/command
```

**Security:** Unauthorized requests receive `401 Unauthorized` with warning logs.

### Enhanced CORS Whitelist

Default whitelist includes all loopback addresses:

```yaml
# Default behavior (when cors_allow_origins not specified)
server:
  cors_allow_origins:
    - "http://localhost:7777"     # Standard localhost
    - "http://127.0.0.1:7777"      # IPv4 loopback
    - "http://[::1]:7777"          # IPv6 loopback
    # Add your LAN origins if you expose UI elsewhere:
    - "http://192.168.1.195:7777"  # Example: Raspberry Pi
```

### Rate Limiting

Two-tier rate limiting:

**1. Global RPM Limit** (per IP, default 60/min):
```yaml
server:
  rate_limit_per_min: 60
```

**2. Per-Actor Token Bucket** (fine-grained control):

Global defaults apply to all actors unless overridden by role:
```yaml
rate_limit:
  capacity: 20           # Max tokens per actor
  refill_rate: 2         # Tokens added per interval
  refill_interval: 1000  # Refill every 1000ms
  
  # Per-role overrides (uses separate buckets)
  roles:
    admin:   { points: 120, durationSec: 60 }  # 120 requests/min
    parent:  { points: 60,  durationSec: 60 }  # 60 requests/min
    guest:   { points: 20,  durationSec: 60 }  # 20 requests/min
    kid:     { points: 10,  durationSec: 60 }  # 10 requests/min
```

**Behavior:**
- If actor has a role AND `rate_limit.roles[role]` exists → use role-specific bucket
- Otherwise → use global defaults (capacity/refill_rate/refill_interval)
- Each role gets isolated buckets (admin won't drain parent's tokens)
- Actor keying: IP + actor ID (preserves per-user isolation)

View current token buckets: `GET /metrics` (search for `assistant_rate_limit_tokens`)

### Prometheus Metrics (Optional)

Switch to `prom-client` for enhanced metrics:

```yaml
telemetry:
  prom_client: true  # When true, uses prom-client; else custom exporter
  anonymize: false   # When true, hashes actor IDs in metrics labels
```

**Benefits:**
- Standard Prometheus default metrics (CPU, memory, event loop, etc.)
- HTTP request duration histogram with route/method/status labels
- Compatible with Grafana dashboards

Install dependency:
```bash
npm install prom-client
```

Access metrics:
```bash
curl http://localhost:7777/metrics
```

**Custom Metrics:**

| Metric | Type | Labels | Description |
|--------|------|--------|-------------|
| `assistant_requests_total` | Counter | `action`, `adapter` | Total requests processed |
| `assistant_errors_total` | Counter | `type` | Total errors by type |
| `assistant_request_duration_seconds` | Histogram | `route`, `method` | Request latency |
| `assistant_circuit_open_total` | Counter | `instance`, `op` | Circuit breaker activations (prevents cascading failures) |
| `assistant_policy_denied_total` | Counter | `role`, `capability`, `reason` | ABAC policy denials (security audit trail) |
| `planner_llm_calls_total` | Counter | `status` | LLM intent classification calls |
| `planner_llm_latency_ms` | Histogram | - | LLM latency distribution |

**Circuit Breaker Metrics:**
- `instance`: Instance ID (e.g., `oh_home`, `kidsweb`)
- `op`: Operation name (e.g., `wifi_set`, `device_block`)
- High values indicate repeated failures; check instance health

**ABAC Denial Metrics:**
- `role`: User role (admin/parent/guest/kid)
- `capability`: Denied capability (e.g., `wifi.set`, `firewall.*`)
- `reason`: Denial reason (`time_restriction`, `ip_mismatch`, `role_denied`, `default_deny`)
- Use for security auditing and policy tuning

### Health & Readiness Checks

Two endpoints for different monitoring purposes:

**1. Liveness: `GET /healthz`** (process health)

Returns 200 if process is alive and critical components responding:
- Vector DB connectivity check
- Memory store health
- Returns 503 if any critical component failing

Use for: **Container orchestrators to restart dead processes**

```json
{
  "ok": true,
  "timestamp": 1234567890,
  "vector_db": { "ok": true, "stats": {...} }
}
```

**2. Readiness: `GET /readyz`** (ready for traffic)

Returns 200 only after full initialization:
- Configs validated
- Plugins loaded
- Memory/vector stores initialized
- Returns 503 during startup or if initialization failed

Use for: **Load balancers to route traffic only when ready**

**Docker Compose users:** If you have a healthcheck on `/healthz`, consider switching to `/readyz` for load balancers to avoid premature traffic routing during startup.

### Policy (ABAC) - Fine-Grained Access Control

**Attribute-Based Access Control** extends role-based permissions with contextual rules.

**Example config (`config/assistant.yaml`):**
```yaml
policies:
  # Admin WiFi operations only from local network during business hours
  - description: "Admins can change WiFi only from LAN during 8-22"
    roles: [admin]
    capabilities: [wifi.set, wifi.get]
    ip_cidr: [192.168.1.0/24]
    time: {from: "08:00", to: "22:00"}
  
  # Kids can only query notes, never modify
  - description: "Kids read-only notes access"
    roles: [kid]
    instances: [global_notes]
    capabilities: [note.get, notes.list, notes.search]
  
  # Guest network management restricted to specific user
  - description: "Only Daniel can manage guest network"
    actors: [daniel]
    capabilities: [wifi.set]
    instances: [standardweb]
```

**Policy attributes (all optional, AND logic):**
- `roles: []` - Allowed roles
- `actors: []` - Specific users (exact match)
- `instances: []` - Target instances
- `capabilities: []` - Operations (supports wildcards: `lights.*`, `*.set`)
- `ip_cidr: []` - IP ranges (CIDR notation)
- `time: {from, to}` - Time window (HH:MM format, supports overnight)

**Policy evaluation:**
1. No policies = allow by default
2. All conditions in a policy must pass (AND)
3. First failing policy stops evaluation
4. Returns 403 with detailed reason on deny

**Test policies:**
```bash
# Denied by IP
curl -X POST http://external-ip:7777/api/command \
  -d '{"input": "change wifi password"}'
# → 403: {"error": "Policy denied", "reason": "ip_denied"}

# Denied by time window
curl -X POST http://localhost:7777/api/command \
  -d '{"input": "set wifi"}'  # at 23:00
# → 403: {"reason": "time_denied", "details": {"window": {...}}}
```

### Vector Database Maintenance

If you encounter dimension mismatches after model changes:

**Manual rebuild** (wipes and reindexes all notes):
```bash
npm run vectors:rebuild global_notes
```

Or via API:
```bash
curl -X POST http://localhost:7777/api/command \
  -H "Content-Type: application/json" \
  -d '{"input": "reindex vectors"}'
```

---

## 🔌 Writing Plugins

Assistant Gateway supports **pluggable architecture** for extending functionality. Plugins are discovered automatically from three sources:

**Plugin locations (precedence order):**
1. **Builtin** - `src/plugins/*/` (core plugins: notes, openhab, openwrt)
2. **Local** - `plugins-local/*/` (project-specific plugins)
3. **NPM** - `node_modules/agw-plugin-*/` (npm packages)

### Plugin Manifest

Each plugin requires `plugin.manifest.json` in its root:

```json
{
  "$schema": "../../config/schema/plugin.manifest.schema.json",
  "name": "echo",
  "version": "1.0.0",
  "apiVersion": "^1.0",
  "capabilities": [
    {
      "name": "echo.say",
      "description": "Echo back the provided text",
      "inputSchema": {
        "type": "object",
        "properties": {
          "text": {"type": "string"}
        },
        "required": ["text"]
      },
      "outputSchema": {
        "type": "object",
        "properties": {
          "text": {"type": "string"},
          "timestamp": {"type": "string", "format": "date-time"}
        }
      }
    }
  ],
  "riskLevel": "low"
}
```

**Manifest fields:**
- `name` - Plugin identifier (lowercase, alphanumeric, dash, underscore)
- `version` - Semver version (e.g., `1.0.0`)
- `apiVersion` - Gateway API compatibility (use `^1.0` for current version)
- `capabilities` - Array of operations with JSON Schema validation
- `riskLevel` - Security classification:
  - `low` - Read-only operations (queries, searches)
  - `medium` - State changes (toggle lights, add notes)
  - `high` - System access (SSH commands, file operations)

### Plugin Code (`index.mjs`)

Export a `createAdapter()` factory function:

```javascript
// plugins-local/echo/index.mjs
export function createAdapter() {
  return {
    async init(instanceId, config) {
      // Optional: Initialize plugin state
      console.log(`[echo] Initialized for: ${instanceId}`);
    },
    
    ops: {
      say({ text }) {
        return {
          text,
          timestamp: new Date().toISOString()
        };
      }
    }
  };
}
```

**Capability naming:** `plugin.operation` (e.g., `echo.say`, `notes.search`)

### API Version Compatibility

Plugins declare API version using semver ranges:
- `^1.0` - Compatible with 1.x.x (recommended)
- `~1.2.0` - Compatible with 1.2.x
- `1.0.0` - Exact version match

**Gateway version:** `1.0.0` (constant: `GATEWAY_PLUGIN_API`)

**Startup behavior:**
- Manifest validation errors → fail-fast
- API version mismatch → fail-fast
- Capability name collisions → fail-fast

### Example: Echo Plugin

See `plugins-local/echo/` for a minimal working example demonstrating:
- Manifest structure
- `createAdapter()` pattern
- Multiple capabilities
- Input/output schemas

**Test the example:**
```bash
npm start
# Server loads echo plugin automatically

curl -X POST http://localhost:7777/api/tool \
  -H "Content-Type: application/json" \
  -d '{
    "plugin": "echo",
    "instance": "echo_test",
    "op": "say",
    "args": {"text": "Hello from echo plugin!"}
  }'
```

---

## 📝 Registering Instances

Instances connect plugins to concrete configurations.

### Instance Config (`config/instances/<name>.yaml`)

```yaml
# config/instances/echo_test.yaml
driver: echo              # Plugin name
description: "Echo test instance"

ops:
  get:
    say: true            # Enable echo.say operation
    reverse: true        # Enable echo.reverse operation
```

### Register in Main Config (`config/assistant.yaml`)

```yaml
instances:
  echo_test:
    driver: echo
    config: ./instances/echo_test.yaml
  
  global_notes:
    driver: notes
    config: ./instances/global_notes.yaml
```

**Driver resolution:**
- `driver` field specifies which plugin to use
- Plugin must be loaded successfully at startup
- Operations enabled via `ops.get` / `ops.set` whitelists

---

## 🔒 Security Model

### Default-Deny Capability Check

**Before ABAC policy evaluation**, dispatcher validates capability existence:

```javascript
// Unknown capability → 400 Bad Request
if (!getCapability(request.capability)) {
  throw Errors.UnknownCapability(
    `Unknown capability: "${request.capability}". ` +
    `Available: ${listCapabilities().join(', ')}`
  );
}
```

**Flow:**
1. Request arrives → Extract capability name
2. **Capability check** → Fail if unknown (default-deny)
3. ABAC policy evaluation → Role/IP/time restrictions
4. Operation whitelist → Instance-level permissions
5. Execute → Call plugin adapter

### Risk Levels

Plugins declare risk level for security auditing:
- **Low** - Read-only, no side effects (searches, queries)
- **Medium** - State changes, reversible (toggle lights, add note)
- **High** - System access, irreversible (SSH, file delete)

**Recommended ABAC policies:**
- `guest` role → only `riskLevel: low` plugins
- `kid` role → `low` + `medium` with IP restrictions
- `admin` role → all risk levels

### Plugin Isolation

- Plugins run in main thread (no worker isolation yet)
- Instance configs isolated via `config/instances/*.yaml`
- Secrets isolated via `secrets/instances/*/`
- Each plugin sees only its own instance config

---

## 🧰 Plugin Scaffold

Create a new local plugin with automatic conformance tests:

```bash
npm run plugin:scaffold my-plugin
npm run test:plugins
```

The scaffold generates:
- `plugins-local/my-plugin/plugin.manifest.json` - Plugin metadata and capabilities
- `plugins-local/my-plugin/index.mjs` - Adapter implementation
- `plugins-local/my-plugin/README.md` - Documentation
- `test/plugin-my-plugin.conformance.mjs` - Automated conformance tests

**Conformance tests verify:**
- Manifest validation (JSON Schema)
- API version compatibility
- Adapter contract (createAdapter, init, ops)
- Capability naming convention (plugin.operation)
- Operation execution (smoke tests)
- Error handling

**Example:**
```bash
# Create new plugin
npm run plugin:scaffold weather

# Edit implementation
# - plugins-local/weather/index.mjs
# - plugins-local/weather/plugin.manifest.json

# Run conformance tests
npm run test:plugins

# Start server (plugin loaded automatically)
npm start
```

---

## 🛡️ Production Hardening

### ABAC Baseline (Default-Deny Policies)

The system implements **Attribute-Based Access Control (ABAC)** with a **default-deny** policy model for enhanced security.

**Key features:**
- **Default-deny** - Explicit allow required (`allow: true` in policies)
- **Time-based access** - Restrict operations to time windows (`time: { from: "08:00", to: "22:00" }`)
- **IP-based access** - Limit operations to specific networks (`ip_cidr: ["192.168.1.0/24"]`)
- **Role-based access** - Enforce role hierarchy (`roles: ["admin", "parent"]`)
- **Capability granularity** - Control specific operations (`capabilities: ["openwrt.wifi_password"]`)

**Example policy (in `config/assistant.yaml`):**
```yaml
policies:
  # 1) Default-deny all
  - name: "default_deny_all"
    deny: true
    capabilities: ["*"]
    reason: "Baseline: explicit allow required"

  # 2) Admin can manage WiFi
  - name: "admin_wifi_management"
    allow: true
    roles: ["admin"]
    capabilities: ["openwrt.wifi_password", "openwrt.dhcp", "openwrt.firewall"]
    time:
      from: "08:00"
      to: "22:00"

  # 3) All authenticated users can search notes
  - name: "notes_read_access"
    allow: true
    roles: ["admin", "parent", "guest", "kid"]
    capabilities: ["notes.search", "notes.get"]
```

**Policy evaluation:**
1. Policies evaluated in order (top to bottom)
2. First matching policy wins
3. If no match → **DENY** (fail-safe default)
4. Use `allow: true` or `deny: true` (mutually exclusive)

**Schema validation:** See `config/schema/assistant.schema.json` for policy structure.

---

### OpenAPI Specification & Type Generation

The project includes a complete **OpenAPI 3.0.3 specification** for API documentation and **TypeScript type generation**.

**Specification file:** `openapi/openapi.yaml`

**Endpoints:**
- `GET /healthz` - Health check
- `GET /metrics` - Prometheus metrics
- `POST /api/assistant` - Main assistant endpoint
- `GET /api/jobs` - List jobs
- `GET /api/jobs/{id}` - Get job details

**Generate TypeScript types:**
```bash
npm run openapi:types
```

This creates `src/types/openapi.d.ts` with type-safe API definitions.

**Usage in code:**
```javascript
/**
 * @type {import('./types/openapi').paths['/api/assistant']['post']['requestBody']['content']['application/json']}
 */
const request = {
  query: "Zapni svetlo v obývačke",
  actor: "david",
  domain: "smarthome"
};
```

**Tooling:**
- Library: `openapi-typescript@^6.7.0` (dev dependency)
- Schema validation: AJV with generated types
- IDE support: Full autocomplete for request/response shapes

---

### Worker Thread Hardening (Resource Limits)

Worker threads now enforce **memory and stack limits** to prevent resource exhaustion from runaway adapters.

**Default limits (in `config/assistant.yaml`):**
```yaml
workers:
  timeoutMs: 15000  # 15s timeout per job
  resourceLimits:
    maxOldGenerationSizeMb: 128   # Old heap: 128 MB
    maxYoungGenerationSizeMb: 64  # Young heap: 64 MB
    stackSizeMb: 4                # Stack: 4 MB
```

**Behavior:**
- Worker exceeds limits → V8 terminates process
- Job fails with `RangeError` or `out of memory` error
- Parent process remains stable (no cascading failures)
- Timeout prevents indefinite hangs

**Tuning guide:**
- **Low-memory environments** (Raspberry Pi): Reduce to 64/32/2 MB
- **High-load APIs**: Increase to 256/128/8 MB
- **Short-lived jobs**: Reduce timeout to 5-10s
- **Long-running tasks** (LLM inference): Increase to 30-60s

**Implementation:** See `src/core/exec/worker-runner.mjs` and `src/core/exec/dispatcher.mjs`.

---

### Per-Role Rate Limiting

Rate limits now support **role-based buckets** for granular traffic control.

**Default role limits (in `config/assistant.yaml`):**
```yaml
rate_limit:
  roles:
    admin:   { points: 120, durationSec: 60 }  # 120 req/min (generous)
    parent:  { points: 60, durationSec: 60 }   # 60 req/min (moderate)
    guest:   { points: 20, durationSec: 60 }   # 20 req/min (limited)
    kid:     { points: 10, durationSec: 60 }   # 10 req/min (restricted)
```

**Behavior:**
- Each role has a **separate token bucket**
- Bucket refills at `points / durationSec` rate
- Request exceeds bucket → `429 Too Many Requests` with role in message
- Fallback to global limiter if role not configured

**Response on limit:**
```json
{
  "error": "Rate limit exceeded for role 'kid'. Try again in 5s."
}
```

**Tuning guide:**
- **High-trust users** (admin): 120-240 req/min
- **Family members** (parent): 60-120 req/min
- **Guests**: 20-40 req/min
- **Kids**: 10-20 req/min (prevent abuse)

**Implementation:** See `src/core/http/rate-limit.mjs`.

---

### Type Safety (JSDoc + @ts-check)

Critical hot paths now include **JSDoc annotations** and **TypeScript checking** (without full TypeScript migration).

**Files with @ts-check:**
- `src/core/exec/dispatcher.mjs` - Tool call dispatcher
- (More files to be annotated incrementally)

**Benefits:**
- **IDE autocomplete** - IntelliSense for function parameters
- **Type errors at edit-time** - Catch bugs before runtime
- **No build step** - Still pure ESM `.mjs` files
- **Incremental adoption** - Enable file-by-file

**Example annotation:**
```javascript
// @ts-check

/**
 * @typedef {Object} RequestContext
 * @property {string} requestId
 * @property {string} [actor] - User ID
 * @property {string} [role] - User role (admin|parent|kid|guest)
 * @property {string} [ip] - Client IP address
 */

/**
 * Dispatch tool call with ABAC enforcement
 * @param {RequestContext} ctx - Request context
 * @param {object} globalCfg - Global config
 * @returns {Promise<any>} - Tool result
 */
async function dispatchTool(ctx, globalCfg) {
  // ...
}
```

**Adoption strategy:**
1. Start with hot paths (dispatcher, planner)
2. Add typedefs for shared types (RequestContext, CapabilityRequest)
3. Use `@ts-expect-error` for complex legacy code
4. Gradually expand coverage

---

## 📝 License

MIT

---

## 🤝 Contributing

Contributions welcome! Please read [ARCHITECTURE.md](./ARCHITECTURE.md) first to understand the project structure.

---

**Version:** 1.0.0  
**Last updated:** 2025-10-21
