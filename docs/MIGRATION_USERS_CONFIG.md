# Migration Guide: User Configuration Externalization

## What Changed?

User identification and RBAC configuration has been moved from `config/assistant.yaml` to a separate file `config/users.yaml`.

## Migration Steps

### 1. Review new structure

**Before (assistant.yaml):**
```yaml
auth:
  ip_to_user_map:
    "192.168.1.74": "lubo"
  ip_cidr_to_user:
    - cidr: "192.168.1.10/32"
      user: "danka"
  roles:
    - id: "admin"
      members_from: ["actor in admins_list"]
```

**After:**

`config/assistant.yaml`:
```yaml
auth:
  users_config: "./config/users.yaml"
```

`config/users.yaml`:
```yaml
ip_to_user_map:
  "192.168.1.74": "lubo"

ip_cidr_to_user:
  - cidr: "192.168.1.10/32"
    user: "danka"

roles:
  - id: "admin"
    members_from: ["actor in admins_list"]

admins_list:
  - "lubo"

users:
  - id: "lubo"
    name: "Ľubo"
    default_role: "admin"
    preferred_language: "sk"
```

### 2. Update your config

✅ **Already migrated!** The default `config/users.yaml` has been created with your current settings.

### 3. Verify

Run the test to verify everything works:
```bash
node test/test-users-config.mjs
```

Expected output:
```
✅ Users loaded: 5
✅ Roles defined: 4
✅ IP mappings: 3
✅ CIDR mappings: 2
```

### 4. Start server

```bash
node src/server.mjs
```

Check logs for:
```
[auth] Loaded users config from: .../config/users.yaml
[auth] Users: 5, Roles: 4
```

## Benefits

1. **Separation of concerns** - User management isolated from system config
2. **Easier maintenance** - Edit users without touching core config
3. **Security** - Can `.gitignore` users.yaml in private deployments
4. **Environment-specific** - Different user configs per environment (dev/prod)
5. **Cleaner diffs** - User changes don't clutter system config history

## Rollback (if needed)

If you need to rollback, simply remove the `users_config` reference and move the config back inline:

```yaml
auth:
  # users_config: "./config/users.yaml"  # Comment out
  
  # Move content back from users.yaml:
  ip_to_user_map:
    "192.168.1.74": "lubo"
  # ... etc
```

## Documentation

- Full guide: `config/USERS_CONFIG.md`
- Quick reference: `config/README_USERS.md`
- Test script: `test/test-users-config.mjs`

---

**Migration completed:** 2025-10-29
