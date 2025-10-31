# Task #4: Adapter Error Model Normalization

## Summary
Replace legacy `return { ok: false, error: '...' }` pattern with normalized `throw Errors.*()` across all adapters.

## Files to Update

### 1. src/plugins/openwrt/openwrt-adapter.mjs
✅ Import added: `import { Errors } from '../../core/errors/app-error.mjs';`

**Replacements needed (17 total):**

| Line | Old Pattern | New Pattern |
|------|-------------|-------------|
| 262 | `return { ok: false, error: 'Failed to parse system info', raw: result.stdout };` | `throw Errors.AdapterError(instanceConfig?.driver, 'system_info', 'Failed to parse system info', { stdout: result.stdout });` |
| 275 | `return { ok: false, error: \`Failed to get status for ${iface}\`, raw: result.stdout };` | `throw Errors.AdapterError(instanceConfig?.driver, op, \`Failed to get status for ${iface}\`, { stdout: result.stdout });` |
| 282 | `if (!section) return { ok: false, error: 'section required (network, system, wireless, etc.)' };` | `if (!section) throw Errors.MissingField('section', { hint: 'network, system, wireless, etc.' });` |
| 291 | `if (!path) return { ok: false, error: 'path required (e.g. network.lan.ipaddr)' };` | `if (!path) throw Errors.MissingField('path', { hint: 'e.g. network.lan.ipaddr' });` |
| 294 | `if (result.stderr) return { ok: false, error: result.stderr };` | `if (result.stderr) throw Errors.AdapterError(instanceConfig?.driver, op, result.stderr);` |
| 305 | `return { ok: false, error: 'path, value, section, and service required' };` | `throw Errors.MissingField('path/value/section/service', { missing: ['path', 'value', 'section', 'service'] });` |
| 325 | `return { ok: false, error: result.stderr };` | `throw Errors.AdapterError(instanceConfig?.driver, op, result.stderr);` |
| 346 | `if (!pkgRaw) return { ok: false, error: 'package name required' };` | `if (!pkgRaw) throw Errors.MissingField('package');` |
| 354 | `return { ok: false, error: result.stderr };` | `throw Errors.AdapterError(instanceConfig?.driver, op, result.stderr);` |
| 362 | `if (!query) return { ok: false, error: 'query required' };` | `if (!query) throw Errors.MissingField('query');` |
| 381 | `return { ok: false, error: \`unknown op: ${op}\` };` | `throw Errors.OperationNotAllowed(op, instanceConfig?.driver);` |
| 420 | `return { ok: false, message: 'SSH configuration missing' };` | `throw Errors.ConfigError('SSH configuration missing');` |
| 438 | `return { ok: false, message: 'SSH command failed' };` | `throw Errors.AdapterError(instanceConfig?.driver, 'health', 'SSH command failed');` |
| 440 | `return { ok: false, message: \`Health check failed: ${err.message}\` };` | `throw Errors.AdapterError(instanceConfig?.driver, 'health', 'Health check failed', {}, err);` |

### 2. src/plugins/openhab/openhab-adapter.mjs

**Import to add:**
```javascript
import { Errors } from '../../core/errors/app-error.mjs';
```

**Replacements needed (6 total):**

| Line | Old Pattern | New Pattern |
|------|-------------|-------------|
| 216 | `if (!item) return { ok: false, error: 'item required' };` | `if (!item) throw Errors.MissingField('item');` |
| 226 | `if (!item \|\| value == null) return { ok: false, error: 'item and value required' };` | `if (!item) throw Errors.MissingField('item'); if (value == null) throw Errors.MissingField('value');` |
| 233 | `if (!query) return { ok: false, error: 'query required' };` | `if (!query) throw Errors.MissingField('query');` |
| 252 | `return { ok: false, error: \`unknown op: ${op}\` };` | `throw Errors.OperationNotAllowed(op, instanceId);` |
| 296 | `return { ok: false, message: \`REST API returned ${response.status}\` };` | `throw Errors.ExternalAPIError('OpenHAB', response.status, \`REST API error\`);` |
| 298 | `return { ok: false, message: \`Health check failed: ${err.message}\` };` | `throw Errors.AdapterError(instanceId, 'health', 'Health check failed', {}, err);` |

### 3. src/plugins/notes/notes-adapter.mjs

**Import to add:**
```javascript
import { Errors } from '../../core/errors/app-error.mjs';
```

**Replacements needed (2 total):**

| Line | Old Pattern | New Pattern |
|------|-------------|-------------|
| 790 | `return { ok: false, message: \`Database not found: ${dbPath}\` };` | `throw Errors.ConfigError(\`Database not found: ${dbPath}\`);` |
| 800 | `return { ok: false, message: \`Health check failed: ${err.message}\` };` | `throw Errors.AdapterError('notes', 'health', 'Health check failed', {}, err);` |

### 4. src/instances/kidsweb/kidsweb-adapter.mjs

Check for legacy error patterns (if any).

## Testing After Changes

1. Run adapter load test:
   ```bash
   node test/test-adapters-load.mjs
   ```

2. Run openwrt security test:
   ```bash
   node test/openwrt-security.test.mjs
   ```

3. Start server and check logs:
   ```bash
   node src/server.mjs
   ```

4. Verify error responses follow new format:
   ```bash
   curl http://localhost:7777/api/instances/kidsweb/ops/invalid_op
   # Should return JSON with: code, message, category, retryable
   ```

## Notes
- All adapters should throw errors instead of returning {ok: false}
- Dispatcher middleware will catch and convert to proper HTTP responses
- Error details should include context (instance, op, etc.)
- Use appropriate error factories: MissingField, AdapterError, OperationNotAllowed, etc.
