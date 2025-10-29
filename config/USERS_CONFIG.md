# Users Configuration Guide

## Overview

The `users.yaml` file contains **user identification and role-based access control (RBAC)** configuration for the assistant gateway. This file is externalized from the main `assistant.yaml` to simplify user management.

## Configuration Reference

### Location
`config/users.yaml`

Loaded by `src/core/auth/load-users-config.mjs` when referenced in `assistant.yaml`:
```yaml
auth:
  users_config: "./config/users.yaml"
```

---

## Configuration Sections

### 1. IP-based Single Sign-On (SSO)

#### Static IP Mappings
Maps specific IP addresses to user IDs for automatic authentication.

```yaml
ip_to_user_map:
  "192.168.1.74": "lubo"       # Ľubo's desktop
  "192.168.1.100": "daniel"    # Daniel's laptop
  "192.168.1.101": "mama"      # Mama's tablet
```

**Purpose:** Prevents users from manually selecting arbitrary user IDs. Authentication happens automatically based on client IP.

#### CIDR Range Mappings
Maps IP ranges to user IDs for dynamic IP scenarios.

```yaml
ip_cidr_to_user:
  - cidr: "192.168.1.10/32"
    user: "danka"
  - cidr: "192.168.1.200/29"   # Range 192.168.1.200-207
    user: "guest"
```

**CIDR Examples:**
- `/32` = Single IP (e.g., `192.168.1.10/32` = only `192.168.1.10`)
- `/29` = 8 IP addresses (e.g., `192.168.1.200/29` = `192.168.1.200` to `192.168.1.207`)
- `/24` = 256 IP addresses (e.g., `192.168.1.0/24` = `192.168.1.0` to `192.168.1.255`)

---

### 2. Role Definitions

Defines roles and how to identify role members.

```yaml
roles:
  - id: "admin"
    members_from:
      - "header.X-User-ID in admins_list"
      - "cookie.user_id in admins_list"
      - "actor in admins_list"
  
  - id: "parent"
    members_from:
      - "global_notes.profile.${actor}.is_parent == true"
  
  - id: "guest"
    members_from:
      - "ip in guest_cidr"
  
  - id: "kid"
    members_from:
      - "global_notes.profile.${actor}.is_kid == true"
```

**Role ID Conventions:**
- `admin` - Full system access
- `parent` - Parent/guardian access
- `kid` - Children with restricted access
- `guest` - Minimal read-only access

**members_from expressions:**
- `header.X-User-ID in admins_list` - Check if HTTP header value is in admin list
- `cookie.user_id in admins_list` - Check if cookie value is in admin list
- `actor in admins_list` - Check if resolved actor ID is in admin list
- `global_notes.profile.${actor}.is_parent == true` - Check note key-value
- `ip in guest_cidr` - Check if IP is in CIDR range list

---

### 3. List Assignments

Lists used in role membership checks.

```yaml
admins_list:
  - "lubo"
  - "mama"

guest_cidr:
  - "192.168.1.200/29"
```

---

### 4. User Profiles (Optional)

User metadata for UI display and preferences.

```yaml
users:
  - id: "lubo"
    name: "Ľubo"
    default_role: "admin"
    preferred_language: "sk"
  
  - id: "daniel"
    name: "Daniel"
    default_role: "parent"
    preferred_language: "sk"
  
  - id: "danka"
    name: "Danka"
    default_role: "kid"
    preferred_language: "sk"
  
  - id: "guest"
    name: "Guest"
    default_role: "guest"
    preferred_language: "en"
```

**Fields:**
- `id` - Unique user identifier (used in IP mappings, ACL checks)
- `name` - Display name for UI
- `default_role` - Default role if not determined by other means
- `preferred_language` - Language code (`sk`, `en`, `cz`)

---

## Integration with ACL

Roles defined here are used in `assistant.yaml` ACL section:

```yaml
# In assistant.yaml
acl:
  roles:
    admin:
      allow_capabilities: ["*"]
    
    parent:
      allow_capabilities:
        - "lights.*"
        - "wifi.*"
        - "notes.*"
    
    kid:
      allow_capabilities:
        - "lights.get"
        - "note.get"
      deny_capabilities:
        - "wifi.*"
        - "firewall.*"
```

---

## Resolution Flow

1. **Client connects** → Extract IP address
2. **IP → User mapping** → Check `ip_to_user_map` or `ip_cidr_to_user`
3. **User → Role mapping** → Evaluate `roles[].members_from` expressions
4. **Role → Capabilities** → Apply ACL from `assistant.yaml`

---

## Examples

### Example 1: Add new user with static IP
```yaml
ip_to_user_map:
  "192.168.1.105": "peter"

users:
  - id: "peter"
    name: "Peter"
    default_role: "parent"
    preferred_language: "sk"
```

### Example 2: Guest network CIDR
```yaml
ip_cidr_to_user:
  - cidr: "192.168.2.0/24"   # Entire 192.168.2.x subnet
    user: "guest"
```

### Example 3: Multi-factor role assignment
```yaml
roles:
  - id: "power_user"
    members_from:
      - "actor in power_users_list"
      - "global_notes.profile.${actor}.level >= 5"

power_users_list:
  - "lubo"
  - "daniel"
```

---

## Security Considerations

1. **IP Spoofing:** IP-based auth assumes trusted local network. Use HTTPS + VPN for internet access.
2. **Role Escalation:** Ensure `members_from` expressions cannot be manipulated by users.
3. **Guest Access:** Limit guest CIDR ranges to isolated subnets.
4. **Admin List:** Keep `admins_list` minimal and audited.

---

## Troubleshooting

### User not authenticated
- Check IP mapping in `ip_to_user_map` or `ip_cidr_to_user`
- Verify client IP is correct (check server logs: `[ip-sso] Resolving user for IP: ...`)
- Check for IPv6 mapping issues (IPv4-mapped IPv6: `::ffff:192.168.1.74`)

### Role not applied
- Verify role `members_from` expression syntax
- Check referenced lists exist (`admins_list`, `guest_cidr`)
- Review server logs: `[rbac] Role ... not defined in ACL`

### Capability denied
- Check ACL configuration in `assistant.yaml` → `acl.roles`
- Verify role has `allow_capabilities` for the requested capability
- Check for `deny_capabilities` override

---

## Related Files

- `config/assistant.yaml` - Main configuration with ACL and capability definitions
- `src/core/auth/load-users-config.mjs` - User config loader
- `src/core/auth/ip-to-user-mapping.mjs` - IP-based SSO resolver
- `src/core/auth/role-resolver.mjs` - Role membership resolver
- `src/router/rbac.mjs` - Capability-based access control

---

## Migration from assistant.yaml

If you have user/role config embedded in `assistant.yaml`, migrate as follows:

**Old (in assistant.yaml):**
```yaml
auth:
  ip_to_user_map:
    "192.168.1.74": "lubo"
  roles:
    - id: "admin"
      members_from: ["actor in admins_list"]
```

**New (split into users.yaml):**

`assistant.yaml`:
```yaml
auth:
  users_config: "./config/users.yaml"
```

`config/users.yaml`:
```yaml
ip_to_user_map:
  "192.168.1.74": "lubo"

roles:
  - id: "admin"
    members_from: ["actor in admins_list"]

admins_list:
  - "lubo"
```

---

**Last updated:** 2025-10-29
