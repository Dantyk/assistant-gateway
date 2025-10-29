# Users Configuration

External user identification and RBAC configuration for assistant-gateway.

## Purpose

This file separates user/role management from main system configuration, making it easier to:
- Manage user access without editing core config
- Version control user changes separately
- Share system config without exposing user data
- Implement different user configs per environment (dev/staging/prod)

## Documentation

See `USERS_CONFIG.md` for detailed configuration guide.

## Quick Reference

### Add new user with static IP
1. Add IP mapping in `ip_to_user_map`
2. Add user profile in `users[]`
3. Optionally add to role lists (e.g., `admins_list`)

### Add role
1. Add role definition in `roles[]`
2. Define `members_from` expressions
3. Add corresponding ACL in `assistant.yaml` → `acl.roles`

### Add guest network
1. Add CIDR range in `ip_cidr_to_user`
2. Map to `guest` user or create new user

## Integration

Loaded by `src/server.mjs` when referenced in `assistant.yaml`:
```yaml
auth:
  users_config: "./config/users.yaml"
```

## Schema Validation

Currently using YAML schema validation via `js-yaml`.
Future: JSON Schema validation for `users.yaml`

---

**Related files:**
- `assistant.yaml` - Main config with ACL capabilities
- `USERS_CONFIG.md` - Detailed documentation
- `src/core/auth/load-users-config.mjs` - Loader implementation
