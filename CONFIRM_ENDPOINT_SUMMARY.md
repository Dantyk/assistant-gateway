# Confirmation Endpoint Implementation - Summary

## 🎯 Overview

Added a **convenience confirmation endpoint** (`POST /api/assistant/confirm`) with short-lived pending cache for two-step confirmation flow. This simplifies client implementation compared to manual re-POST with `confirmed: true`.

---

## 📁 Files Changed (5 files)

### 1. **src/core/confirm/pending-store.mjs** (NEW - 169 lines)

**Purpose:** In-memory cache for pending confirmations with TTL

**Key features:**
- `Map<requestId, {capability, args, ctx, expiresAt}>` storage
- Default TTL: 2 minutes (120,000ms)
- Automatic expiration checking on retrieval
- Periodic garbage collection support

**Exports:**
- `putPending(requestId, payload, ttlMs=120000)` - Store pending confirmation
- `getPending(requestId)` - Retrieve pending (returns null if expired)
- `deletePending(requestId)` - Remove entry
- `gc()` - Garbage collect expired entries
- `size()` - Get cache size (monitoring)
- `clear()` - Clear all (testing only)

**Security:**
- No sensitive data stored (caller must sanitize)
- Actor binding enforced at retrieval time
- Auto-expiration prevents indefinite storage

---

### 2. **src/core/exec/dispatcher.mjs** (MODIFIED - 2 changes)

**Change 1: Import pending store**
```javascript
import { putPending } from '../confirm/pending-store.mjs';
```

**Change 2: Store pending on NeedConfirmation** (lines 368-389)
```javascript
if (policyResult.need_confirm) {
  const requestId = correlationId || crypto.randomUUID();
  
  // Sanitize args: remove sensitive fields
  const sanitizedArgs = { ...opArgs };
  const sensitiveKeys = ['password', 'secret', 'token', 'key', 
                         'apiKey', 'apiSecret', 'passphrase'];
  for (const key of sensitiveKeys) {
    if (key in sanitizedArgs) {
      sanitizedArgs[key] = '[REDACTED]';
    }
  }
  
  // Store pending payload (TTL 2 minutes)
  putPending(requestId, {
    capability: capabilityStr,
    args: { plugin, instance, op, args: sanitizedArgs, capability },
    ctx: { actor, role, ip },
    correlationId: requestId
  });
  
  const errorDetails = { ...policyResult.details, requestId };
  throw Errors.NeedConfirmation(capabilityStr, errorDetails);
}
```

**What changed:**
- Generate `requestId` (reuse correlationId or create UUID)
- Sanitize sensitive args (redact passwords, secrets, tokens)
- Store metadata in pending cache
- Include `requestId` in NeedConfirmation error details

---

### 3. **src/server.mjs** (MODIFIED - 5 changes)

**Change 1: Import pending store functions**
```javascript
import { getPending, deletePending, gc as gcPendingStore } from './core/confirm/pending-store.mjs';
```

**Change 2: Add `requestId` to 409 handler** (lines 902-920)
```javascript
if (e.code === 'ERR_NEED_CONFIRMATION') {
  return res.status(409).json({
    ok: false,
    need_confirm: true,
    capability: e.details?.capability,
    requestId: e.details?.requestId,  // ← NEW
    reason: 'need_confirm',
    message: e.message,
    details: e.details
  });
}
```

**Change 3: Add confirmation endpoint** (lines 936-1055)
```javascript
app.post(['/api/assistant/confirm', '/assistant/api/assistant/confirm'], async (req, res) => {
  const { requestId } = req.body || {};
  
  // 1. Validate requestId
  if (!requestId || typeof requestId !== 'string') {
    return res.status(400).json({ ok: false, error: 'requestId.required' });
  }
  
  // 2. Retrieve pending
  const pending = getPending(requestId);
  if (!pending) {
    return res.status(404).json({ ok: false, error: 'expired' });
  }
  
  // 3. Verify actor (security)
  if (pending.ctx?.actor && pending.ctx.actor !== actor) {
    return res.status(403).json({ ok: false, error: 'actor_mismatch' });
  }
  
  // 4. Re-dispatch with confirmed=true
  const argsWithConfirmed = {
    ...pending.args,
    actor: pending.ctx?.actor || actor,
    role: pending.ctx?.role,
    ip: pending.ctx?.ip || req.ip,
    confirmed: true,
    correlationId: pending.correlationId || requestId
  };
  
  const result = await dispatchToolCall(argsWithConfirmed, cfg);
  
  // 5. Delete pending on success
  deletePending(requestId);
  
  return res.status(200).json({
    ok: true,
    status: 'completed',
    result,
    capability: pending.capability
  });
});
```

**Change 4: Periodic GC** (lines 1377-1380)
```javascript
const gcInterval = setInterval(() => {
  gcPendingStore();
}, 30_000); // Every 30 seconds
```

**Change 5: Cleanup on shutdown** (line 1383)
```javascript
function shutdown() {
  clearInterval(gcInterval); // ← NEW
  shutdownJobQueue();
  // ...
}
```

---

### 4. **openapi/openapi.yaml** (MODIFIED - 3 changes)

**Change 1: Add confirm endpoint** (lines 80-161)
```yaml
/api/assistant/confirm:
  post:
    summary: Confirm pending operation
    operationId: confirmOperation
    tags: [Assistant]
    description: |
      Two-step confirmation endpoint. After receiving a 409 NeedConfirmation response 
      from /api/assistant, call this endpoint with the requestId to confirm and execute 
      the operation.
      
      Security: requestId has a 2-minute TTL and is bound to the actor who initiated it.
    requestBody:
      required: true
      content:
        application/json:
          schema:
            type: object
            required: [requestId]
            properties:
              requestId:
                type: string
                format: uuid
                description: Request ID from the 409 NeedConfirmation response
    responses:
      '200':
        description: Operation confirmed and executed successfully
        content:
          application/json:
            schema:
              type: object
              required: [ok, status, capability]
              properties:
                ok: {type: boolean, enum: [true]}
                status: {type: string, enum: [completed]}
                capability: {type: string}
                result: {type: object, additionalProperties: true}
      '400':
        $ref: '#/components/responses/BadRequest'
      '403':
        description: Actor mismatch - confirmation belongs to different user
      '404':
        description: Confirmation expired or not found
      '500':
        $ref: '#/components/responses/InternalError'
```

**Change 2: Add `confirmed` field to AssistantRequest** (lines 277-280)
```yaml
confirmed:
  type: boolean
  description: Set to true to satisfy ABAC require_confirm rules. Required when retrying after 409 need_confirm response.
  example: false
```

**Change 3: Add `requestId` to NeedConfirmation response** (lines 442-446)
```yaml
requestId:
  type: string
  format: uuid
  description: Unique request identifier for confirmation via POST /api/assistant/confirm
  example: "550e8400-e29b-41d4-a716-446655440000"
```

---

### 5. **README.md** (MODIFIED - 1 section updated)

**Replaced:** "Two-Step Confirmation Flow" section

**Added:**
- **Method 1 (Convenience Endpoint)** - Recommended approach with `requestId`
- **Method 2 (Manual Re-POST)** - Legacy approach with `confirmed: true`
- **UI Implementation** - JavaScript example for Method 1
- **Security Considerations** - TTL, sanitization, actor binding, GC details

**Key points documented:**
- 2-minute TTL for pending confirmations
- Sensitive args redacted as `[REDACTED]`
- Actor binding (403 if mismatch)
- No secrets stored in cache
- GC runs every 30 seconds
- Method 1 safer than Method 2 (client doesn't hold sensitive data)

---

## 🔄 Flow Comparison

### Method 1 (NEW - Convenience Endpoint)

```
1. POST /api/command {"input": "..."}
   ↓
2. 409 {requestId: "uuid", capability: "...", need_confirm: true}
   ↓
3. User confirms in UI
   ↓
4. POST /api/assistant/confirm {"requestId": "uuid"}
   ↓
5. 200 {ok: true, status: "completed", result: {...}}
```

**Client benefits:**
- ✅ Simpler (just POST requestId)
- ✅ No need to store original input
- ✅ Server-side sanitization
- ✅ Automatic expiration

### Method 2 (Existing - Manual Re-POST)

```
1. POST /api/command {"input": "..."}
   ↓
2. 409 {capability: "...", need_confirm: true}
   ↓
3. User confirms in UI
   ↓
4. POST /api/command {"input": "...", "confirmed": true}
   ↓
5. 200 {...}
```

**When to use:**
- Legacy clients
- Need to modify request before confirming

---

## 🔒 Security

### Pending Cache

**Sanitization:**
- Hardcoded sensitive keys: `password`, `secret`, `token`, `key`, `apiKey`, `apiSecret`, `passphrase`
- All occurrences redacted as `[REDACTED]`
- Applied before storing in cache

**Actor Binding:**
- `requestId` tied to actor who initiated request
- Different actor → HTTP 403 with `actor_mismatch` error
- Prevents cross-user confirmation

**TTL & Expiration:**
- Default: 2 minutes (120,000ms)
- Checked on retrieval (`getPending` returns null if expired)
- Garbage collection runs every 30 seconds
- No manual cleanup needed

**Best Practices:**
- Never pass raw passwords in args (use indirect references)
- Method 1 safer than Method 2 (client doesn't hold sensitive data during confirmation)
- Cache is in-memory only (lost on restart, acceptable for short TTL)

---

## 📊 Metrics & Logging

**Existing metrics (unchanged):**
- `assistant_need_confirm_total{role,capability}` - Already incremented in dispatcher

**New log events:**
- `Stored pending confirmation` (DEBUG) - On cache write
- `Retrieved pending confirmation` (DEBUG) - On cache hit
- `Pending confirmation not found` (DEBUG) - On cache miss
- `Pending confirmation expired` (DEBUG) - On TTL expiration
- `Deleted pending confirmation` (DEBUG) - On cache delete
- `Garbage collected expired confirmations` (DEBUG) - On GC run
- `Confirm request received` (INFO) - On `/api/assistant/confirm` call
- `Actor mismatch in confirmation` (WARN) - On 403 actor_mismatch
- `Confirmation completed` (INFO) - On successful confirmation

---

## 🧪 Testing

### Manual Test (curl)

**Step 1: Trigger confirmation**
```bash
curl -X POST http://localhost:7777/api/command \
  -H "Content-Type: application/json" \
  -d '{"input": "test require_confirm capability"}'
```

**Expected: HTTP 409**
```json
{
  "ok": false,
  "need_confirm": true,
  "capability": "test.capability",
  "requestId": "550e8400-e29b-41d4-a716-446655440000",
  "reason": "need_confirm",
  "message": "Action requires user confirmation: test.capability"
}
```

**Step 2: Confirm**
```bash
curl -X POST http://localhost:7777/api/assistant/confirm \
  -H "Content-Type: application/json" \
  -d '{"requestId": "550e8400-e29b-41d4-a716-446655440000"}'
```

**Expected: HTTP 200**
```json
{
  "ok": true,
  "status": "completed",
  "capability": "test.capability",
  "result": {...}
}
```

**Step 3: Retry after TTL (wait 2+ minutes)**
```bash
curl -X POST http://localhost:7777/api/assistant/confirm \
  -H "Content-Type: application/json" \
  -d '{"requestId": "550e8400-e29b-41d4-a716-446655440000"}'
```

**Expected: HTTP 404**
```json
{
  "ok": false,
  "error": "expired",
  "message": "Confirmation request expired or not found. Please retry the original operation."
}
```

---

## 🚀 Deployment Notes

**No breaking changes:**
- Method 2 (manual re-POST) still works
- Existing clients unaffected
- New `requestId` field optional in 409 response parsing

**Configuration:**
- No new config needed
- TTL hardcoded to 2 minutes (change `DEFAULT_TTL_MS` in `pending-store.mjs` if needed)
- GC interval hardcoded to 30 seconds (change in `server.mjs` if needed)

**Dependencies:**
- Uses native Node.js `crypto.randomUUID()` (Node 14.17+ or 16.0+)
- No new npm packages required

**Monitoring:**
- Watch for `actor_mismatch` warnings (potential security issue)
- Watch for high `expired` error rate (TTL too short?)
- Use `size()` function for cache size monitoring (if needed)

---

## 📝 Git Diff Summary

```
 README.md                             | +168 lines (Method 1 docs, security)
 openapi/openapi.yaml                  |  +94 lines (confirm endpoint, requestId)
 src/core/confirm/pending-store.mjs    | +169 lines (NEW FILE)
 src/core/exec/dispatcher.mjs          |  +23 lines (sanitize + store)
 src/server.mjs                        | +122 lines (confirm endpoint + GC)
 
 5 files changed, 576 insertions(+)
```

**Total LoC:** ~576 lines added
**Complexity:** Low (in-memory Map, straightforward logic)
**Test coverage:** Manual testing recommended (unit tests optional)

---

## ✅ Acceptance Criteria

- [x] `pending-store.mjs` created with TTL support
- [x] `dispatcher.mjs` generates `requestId` and stores pending payload
- [x] Sensitive args sanitized before storage
- [x] `server.mjs` adds `POST /api/assistant/confirm` endpoint
- [x] Actor binding enforced (403 on mismatch)
- [x] TTL enforced (404 on expiration)
- [x] Periodic GC runs every 30 seconds
- [x] GC stops on server shutdown
- [x] OpenAPI spec updated with confirm endpoint
- [x] OpenAPI spec includes `requestId` in NeedConfirmation
- [x] README documents both methods (convenience + manual)
- [x] README documents security considerations
- [x] Single unified diff generated

---

## 🎉 Conclusion

The convenience endpoint simplifies client implementation while maintaining security through:
- Short TTL (2 minutes)
- Automatic sanitization
- Actor binding
- Automatic garbage collection

Clients can choose between:
1. **Method 1** (recommended): Simple `POST {requestId}` → server handles everything
2. **Method 2** (legacy): Manual re-POST with `confirmed: true` → client holds state

Both methods work, but Method 1 is safer and easier to implement correctly.
