# Legacy Tests

This folder contains deprecated tests that use the old domain-based routing system.

## ⚠️ Deprecation Notice

These tests are **deprecated** and kept only for reference. They may be removed in future versions.

**Modern approach:** Use capability-based routing via `planner.mjs`.

## Files

### test-bm25.mjs
- **Status:** DEPRECATED
- **Purpose:** Test BM25 keyword scoring for domain signals
- **Replacement:** `test/test-planner.mjs` for capability-based routing tests
- **Migration:**
  - OLD: Domain signals (keywords, regex, capabilities)
  - NEW: Capability matching via adapter `getCapabilities()` + semantic search

## Why Deprecated?

The domain-based routing system used:
1. **Domains** with predefined signals (keywords, regex patterns)
2. **BM25** keyword scoring
3. **Static capability lists** per domain

The new capability-based routing uses:
1. **Profiles** with dynamic adapter selection
2. **Capability discovery** from adapters via `getCapabilities()`
3. **Semantic search** on capability examples
4. **ACL enforcement** at capability level

## See Also

- `test/router-cli.mjs` - CLI for testing routing (defaults to planner)
- `test/test-planner.mjs` - Comprehensive planner tests
- `test/test-config-load.mjs` - Profile-based config tests
- `test/test-rbac-roles.sh` - Capability-based ACL tests
