# Quick Wins Implementation Status

Tento dokument popisuje implementáciu 6 "quick wins" pre zlepšenie architektúry assistant-gateway.

---

## ✅ A) Adapter kontrakt (IMPLEMENTOVANÉ)

**Účel:** Stabilné rozhranie pre všetky adaptery s povinnými metódami.

**Zmeny:**
1. **NEW:** `src/core/contracts/adapter.mjs`
   - `ensureAdapter(adapter, name)` - validácia contract
   - `ensureOperation(op)` - validácia operácií

2. **UPDATED:** `src/plugins/notes/notes-adapter.mjs`
   - Pridané: `init()`, `listOps()`, `health()`
   - Health check: validácia SQLite databázy

3. **UPDATED:** `src/plugins/openwrt/openwrt-adapter.mjs`
   - Pridané: `init()`, `listOps()`, `health()`
   - Health check: SSH conectivita test (5s timeout)

4. **UPDATED:** `src/plugins/openhab/openhab-adapter.mjs`
   - Pridané: `init()`, `listOps()`, `health()`
   - Health check: REST API `/rest/systeminfo` test

5. **UPDATED:** `src/core/exec/dispatcher.mjs`
   - Import `ensureAdapter`
   - Validácia všetkých adapterov pri `initDispatcher()`
   - Volanie `adapter.init(instanceId, config)` pre každú inštanciu

**Contract rozhranie:**
```javascript
export async function init(instanceId, instanceConfig) { }
export function listOps() { return [{id, operation, params}]; }
export async function health(instanceConfig) { return {ok, message}; }
export async function handle(ctx) { } // už existuje
```

**Použitie:**
```javascript
import { ensureAdapter } from './core/contracts/adapter.mjs';

const adapter = await import('./plugins/notes/notes-adapter.mjs');
ensureAdapter(adapter, 'notes'); // throws if invalid
await adapter.init('global_notes', config);
const status = await adapter.health(config);
console.log(status); // {ok: true, message: '...'}
```

---

## ✅ B) ABAC/Policy vrstva (IMPLEMENTOVANÉ)

**Účel:** Attribute-Based Access Control pre jemnozrnné oprávnenia.

**Zmeny:**
1. **NEW:** `src/core/policy/abac.mjs`
   - `evalPolicies(policies, ctx)` - AND logic evaluation
   - Podpora: roles, actors, instances, capabilities (wildcards), IP/CIDR, time windows
   - Detailné error messages s dôvodom (role_denied, ip_denied, time_denied, etc.)

2. **UPDATED:** `src/core/exec/dispatcher.mjs`
   - Import `evalPolicies`
   - Enforcement v `dispatchToolCall()` pred handle()
   - Returns 403 s reason a details pri deny
   - Context: actor, role, instanceId, capability, ip, now

3. **UPDATED:** `config/schema/assistant.schema.json`
   - Pridaná `policies` array do root schema
   - Validácia: CIDR pattern, time HH:MM pattern
   - Všetky atribúty voliteľné (AND logic)

4. **UPDATED:** `README.md`
   - Nová sekcia "Policy (ABAC) - Fine-Grained Access Control"
   - 3 príklady: admin WiFi, kids read-only, user-specific
   - Test scenarios s curl príkladmi

**Policy príklad:**
```yaml
policies:
  # Admin WiFi z LAN počas 8-22h
  - roles: [admin]
    capabilities: [wifi.set]
    ip_cidr: [192.168.1.0/24]
    time: {from: "08:00", to: "22:00"}
  
  # Kids read-only notes
  - roles: [kid]
    instances: [global_notes]
    capabilities: [note.get, notes.*]
```

**Supported wildcards:**
- `*` - všetko
- `lights.*` - všetky light operations
- `*.set` - všetky set operations

**Time windows:**
- Overnight support: `{from: "22:00", to: "06:00"}`
- Format: HH:MM (24-hour)

**Status:** ✅ DONE

---

## ✅ C) Correlation/Trace-ID (IMPLEMENTOVANÉ)

**Účel:** Spojiť všetky logy jedného requestu cez correlation ID.

**Zmeny:**
1. **UPDATED:** `src/server.mjs`
   - Middleware generuje UUID pre každý request (alebo použije klient header)
   - `req.correlationId = cid`
   - Response header: `x-correlation-id: {uuid}`
   - Pridané do logov: 'Incoming request', 'Request completed'

2. **UPDATED:** `src/core/exec/dispatcher.mjs`
   - Pridaný `correlationId` parameter do `dispatchToolCall()`
   - Propaguje do adapter `handle()` ctx
   - Adaptery môžu logovať s `ctx.correlationId`

3. **UPDATED:** `src/core/telemetry/logger.mjs`
   - Auto-preserve `meta.correlationId` ak je prítomné
   - JSON format: `{"timestamp","level","message","correlationId","..."}`
   - Text format: includes in meta JSON

**Použitie:**
```bash
# Client môže poslať vlastný correlation ID
curl -H "x-correlation-id: my-trace-123" http://localhost:7777/api/command \
  -d '{"input": "..."}'

# Response vracia rovnaký ID
# x-correlation-id: my-trace-123

# V logoch:
# {"correlationId":"my-trace-123","actor":"lubo","op":"note_set"}
```

**Výhody:**
- Sledovanie requestu naprieč microservices
- Debugging distribuovaných systémov
- Grafana/Loki queries: `{correlationId="..."}`

**Status:** ✅ DONE

---

## ✅ D) Procesová izolácia (worker_threads) (IMPLEMENTOVANÉ)

**Účel:** Spúšťať "shell/network" adaptery v worker threads s concurrency control.

**Zmeny:**
1. **NEW:** `src/workers/adapter-worker.mjs`
   - Worker script ktorý beží v izolovanej worker thread
   - Dynamic import adapter modulu
   - Executes `adapter.handle(ctx)` a vracia cez `parentPort`
   - Error handling s structured errors {message, stack, code, name}

2. **NEW:** `src/core/exec/worker-runner.mjs`
   - Pool manager s per-instance concurrency control
   - `configurePool(instanceId, {concurrency})` - init pool
   - `runAdapter(instanceId, modulePath, job, opts)` - execute s queue
   - `spawnJob(modulePath, job, timeoutMs)` - spawn worker s timeout
   - `getPoolStats(instanceId)` - monitoring API
   - `clearPools()` - cleanup pre testing
   - FIFO queue keď concurrency limit exceeded
   - Timeout protection (default 15s) s worker termination
   - Auto-process queued tasks po completion

3. **UPDATED:** `src/core/exec/dispatcher.mjs`
   - Import `runAdapter`, `configurePool` z worker-runner
   - Conditional routing v `dispatchToolCall()`:
     - Shell adaptery (openwrt, kidsweb): worker pool
     - Ostatné (notes, openhab): direct handle()
   - Worker config support: concurrency, timeout_ms
   - Error handling pre worker failures (code, message)

4. **UPDATED:** `config/schema/adapter.schema.json`
   - Pridaný `worker` object do adapter schema
   - Properties: `enabled` (bool), `concurrency` (1-10), `timeout_ms` (min 1000)
   - Defaults: enabled=false, concurrency=2, timeout_ms=15000
   - Description: "Worker thread configuration for process isolation"

**Worker pool features:**
- **Per-instance pools:** každá inštancia má vlastný limit
- **FIFO queue:** fair scheduling keď limit reached
- **Timeout protection:** worker.terminate() po timeout
- **Structured errors:** {ok, error: {code, message, stack}}
- **Dynamic imports:** hot reload support bez reštartu
- **Stats API:** `getPoolStats(instanceId)` pre monitoring

**Config príklad:**
```yaml
adapters:
  - id: kidsweb
    type: openwrt
    worker:
      concurrency: 2  # max 2 paralelné SSH operácie
      timeout_ms: 15000
```

**Použitie:**
```javascript
// Auto routing v dispatcheri
const result = await dispatchToolCall(actor, context, instanceId, op, args, correlationId);

// Worker použitý pre: openwrt, kidsweb
// Direct handle pre: notes, openhab

// Monitoring
import { getPoolStats } from './core/exec/worker-runner.mjs';
const stats = getPoolStats('kidsweb');
console.log(stats); // {concurrency: 2, inFlight: 1, queued: 3}
```

**Výhody:**
- **Process isolation:** SSH/shell crashes nespadia main thread
- **Concurrency control:** max N paralelných SSH na inštanciu
- **Timeout protection:** hung SSH connections sa terminujú
- **Fair scheduling:** FIFO queue keď busy
- **Backpressure:** queue limituje system load

**Status:** ✅ DONE

---

## ✅ E) Job queue (persistent retry) (IMPLEMENTOVANÉ)

**Účel:** Perzistentná fronta pre dlhé operácie (reindex, bulk UCI).

**Zmeny:**
1. **NEW:** `src/core/jobs/queue.mjs`
   - SQLite-based persistent queue (survives restarts)
   - `initQueue(opts)` - initialize with config
   - `registerRunner(type, fn)` - register job processors
   - `enqueue(job)` - add job to queue
   - `getJob(id)` - get job details
   - `listJobs(filters)` - query jobs (status, type, limit)
   - `cancelJob(id)` - cancel pending job
   - `getStats()` - queue statistics
   - `cleanupOldJobs(olderThanMs)` - delete old completed/failed jobs
   - Retry with exponential backoff (5s base, max 5min)
   - Concurrency control (default: 5 concurrent jobs)
   - Priority support (higher = runs first)
   - Scheduled jobs (run_after timestamp)
   - Polling interval: 5s (configurable)

2. **NEW:** `src/server-jobs.mjs`
   - HTTP API router for job queue
   - `POST /api/jobs` - enqueue new job
   - `GET /api/jobs` - list jobs with filters
   - `GET /api/jobs/:id` - get job details
   - `DELETE /api/jobs/:id` - cancel job
   - `GET /api/jobs-stats` - queue statistics
   - `POST /api/jobs-cleanup` - cleanup old jobs
   - `setupJobQueue(opts)` - initialize queue + runners
   - `shutdownJobQueue()` - graceful shutdown
   - Sample runners: `vectors.reindex`, `uci.bulk_commit`, `system.backup`

3. **UPDATED:** `src/server.mjs`
   - Import `setupJobQueue`, `shutdownJobQueue`
   - Initialize job queue on startup with config
   - Mount `/api/jobs*` routes
   - Graceful shutdown with `shutdownJobQueue()`
   - Config support: `jobs.db_path`, `jobs.poll_interval`, `jobs.max_retries`, `jobs.concurrency`

4. **NEW:** `test/test-job-queue.mjs`
   - Test 1: Basic job processing
   - Test 2: Retry mechanism (optional, use --retry flag)
   - Test 3: Concurrency control
   - Test 4: Job listing and filtering
   - Test 5: Cleanup old jobs

**Job Queue Features:**
- **Persistent storage:** SQLite database (data/jobs.db)
- **Retry logic:** Exponential backoff (5s → 10s → 20s → ... → max 5min)
- **Concurrency control:** Configurable max parallel jobs (default: 5)
- **Priority:** Higher priority jobs run first
- **Scheduled jobs:** Delay execution via `runAfter` timestamp
- **Status tracking:** pending → running → completed|failed|cancelled
- **Automatic polling:** 5s interval (configurable)
- **Graceful shutdown:** Stops polling, closes DB

**Config příklad:**
```yaml
jobs:
  db_path: ./data/jobs.db
  poll_interval: 5000      # 5s
  max_retries: 3
  concurrency: 5           # max 5 parallel jobs
```

**API príklad:**
```bash
# Enqueue job
curl -X POST http://localhost:7777/api/jobs \
  -H "Content-Type: application/json" \
  -d '{
    "type": "vectors.reindex",
    "payload": {"instance": "global_notes"},
    "priority": 1,
    "maxRetries": 3
  }'

# Response: {"ok": true, "jobId": "uuid", "message": "Job enqueued"}

# Check status
curl http://localhost:7777/api/jobs/{uuid}

# Response: {"ok": true, "job": {...status, result...}}

# List jobs
curl http://localhost:7777/api/jobs?status=completed&limit=10

# Get stats
curl http://localhost:7777/api/jobs-stats

# Response: {"ok": true, "stats": {pending: 2, running: 1, completed: 50, ...}}

# Cancel job
curl -X DELETE http://localhost:7777/api/jobs/{uuid}

# Cleanup old jobs (7+ days)
curl -X POST http://localhost:7777/api/jobs-cleanup \
  -d '{"olderThanDays": 7}'
```

**Registered Sample Runners:**
1. `vectors.reindex` - Reindex vector embeddings for instance
2. `uci.bulk_commit` - Apply bulk UCI changes to OpenWrt
3. `system.backup` - Create system backup

**Custom Runner Example:**
```javascript
import { registerRunner } from './core/jobs/queue.mjs';

registerRunner('my.custom_job', async (payload) => {
  // payload = data from enqueue()
  const { target, options } = payload;
  
  // Do work...
  await doSomethingAsync(target, options);
  
  // Return result (stored in DB)
  return { success: true, processedItems: 123 };
});
```

**Status:** ✅ DONE

---

## ⏳ F) Normalizovaný error model (PENDING)

**Účel:** Typované chyby + centrálne error middleware.

**Plán:**
- `src/core/errors/app-error.mjs` - `AppError` class + factory methods
- `src/core/errors/middleware.mjs` - Express error handler
- Adaptery/dispatcher - throw `AppError` namiesto `{ ok: false }`

**Príklad:**
```javascript
import { Errors } from './core/errors/app-error.mjs';

// In adapter
if (!allowed) throw Errors.Forbidden('Policy denied', { reason: 'role' });
if (!param) throw Errors.BadRequest('Missing param: key');
if (timeout) throw Errors.Timeout('SSH timeout after 15s');

// Response
{
  "ok": false,
  "error": {
    "code": "ERR_FORBIDDEN",
    "category": "auth",
    "retryable": false,
    "message": "Policy denied",
    "details": {"reason": "role"}
  }
}
```

**Status:** Not yet implemented

---

## Testing

**A) Adapter Contract:**
```bash
# Test contract validation
node -e "
import('./src/core/contracts/adapter.mjs').then(m => {
  import('./src/plugins/notes/notes-adapter.mjs').then(a => {
    m.ensureAdapter(a, 'notes');
    console.log('✅ Notes adapter contract valid');
  });
});
"

# Test health checks
node -e "
import('./src/plugins/openwrt/openwrt-adapter.mjs').then(a => {
  const cfg = {ssh:{host:'192.168.1.1',user:'root',key_file:'./secrets/id_rsa'}};
  a.health(cfg).then(r => console.log('Health:', r));
});
"
```

**Commit checklist:**
- [x] Adapter contract interface defined
- [x] All 3 adapters implement contract (notes, openwrt, openhab)
- [x] Dispatcher validates and inits adapters
- [x] ABAC policy layer (evalPolicies, dispatcher enforcement, schema, docs)
- [x] Correlation IDs (middleware, dispatcher, logger auto-include)
- [x] Worker thread isolation (worker-runner, adapter-worker, dispatcher routing, schema)
- [x] Job queue (SQLite queue, retry logic, HTTP API, sample runners, tests)
- [ ] Error model

---

## Next Steps

1. **Commit A)** Adapter contract changes
2. **Implement B)** ABAC policy layer (1-2 hodiny)
3. **Implement C)** Correlation IDs (30 min)
4. **Test** A+B+C v produkcii
5. **Implement D)** Worker isolation (2-3 hodiny)
6. **Implement E+F)** Queue + Errors (3-4 hodiny)

**Estimated total:** ~8-12 hodín práce pre všetky quick wins.
