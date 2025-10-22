# Role Resolution & RBAC Implementation

## Overview
The role resolution system determines user roles based on auth configuration rules, enabling Role-Based Access Control (RBAC) for domain and instance access.

## Architecture

### Components
- **`src/core/auth/role-resolver.mjs`** - Main role resolution logic
- **`src/server.mjs`** - Integration in orchestrate() function
- **`src/router/rbac.mjs`** - RBAC pre-filtering in router
- **`config/assistant.yaml`** - Auth config (roles, policies, enforcement)

### Flow
```
HTTP Request → resolveUserRole() → Role → Router RBAC → Eligible Domains → Scoring → Final Domain
```

## Role Definitions (config/assistant.yaml)

### Roles
```yaml
auth:
  roles:
    - id: "admin"
      members_from: 
        - "header.X-User-ID in admins_list"
        - "cookie.user_id in admins_list"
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

### Policies
```yaml
auth:
  policies:
    domains:
      my-smarthome:
        allow_roles: ["admin", "parent"]
        deny_roles: ["guest", "kid"]
      my-intranet:
        allow_roles: ["admin", "parent"]
        deny_roles: []
      general:
        allow_roles: ["admin", "parent", "guest", "kid"]
        deny_roles: []
```

## Rule Types

### 1. Header Check
**Syntax:** `"header.X-User-ID in admins_list"`
- Reads header value from request
- Checks if value exists in notes list
- Example: `X-User-ID: lubo` checks if "lubo" is in `admins_list`

### 2. Cookie Check
**Syntax:** `"cookie.user_id in admins_list"`
- Parses Cookie header
- Checks if cookie value exists in notes list
- Example: `Cookie: user_id=admin` checks if "admin" is in `admins_list`

### 3. Notes Profile Check
**Syntax:** `"global_notes.profile.${actor}.is_parent == true"`
- Replaces `${actor}` with actual actor ID
- Loads value from global_notes
- Compares with expected value
- Example: For actor "mama", checks `profile.mama.is_parent == true`

### 4. IP CIDR Check
**Syntax:** `"ip in guest_cidr"`
- Gets client IP from `req.ip` or `req.socket.remoteAddress`
- Loads CIDR list from notes
- Checks if IP matches any CIDR range
- Example: `192.168.1.100` matches `192.168.1.0/24` in `guest_cidr`

## Implementation Details

### resolveUserRole(ctx, authConfig)
**Parameters:**
- `ctx.actor` - User identifier (from headers/cookies/IP)
- `ctx.req` - Express request object
- `ctx.notesPlugin` - global_notes plugin instance
- `authConfig` - Auth section from assistant.yaml

**Returns:** `Promise<string>` - Role ID ('admin', 'parent', 'guest', 'kid')

**Logic:**
1. Iterate through roles in order (admin → parent → guest → kid)
2. For each role, evaluate all `members_from` rules
3. Return first matching role
4. Default to 'guest' if no rules match

### evaluateRule(rule, context)
**Parameters:**
- `rule` - Rule string (e.g., "header.X-User-ID in admins_list")
- `context` - { actor, req, notesPlugin }

**Returns:** `Promise<boolean>` - True if rule matches

**Logic:**
1. Parse rule format: `source comparison target`
2. Extract value from source (header/cookie/notes/ip)
3. Load target data (list from notes or direct value)
4. Compare using specified operator (in, ==)
5. Return match result

### Helper Functions

#### loadList(listName, notesPlugin)
Loads array from global_notes by key.
- Example: `loadList('admins_list', plugin)` → `['lubo', 'admin', 'root']`
- Handles JSON parsing
- Returns empty array on error

#### loadNotesValue(path, notesPlugin)
Loads value from notes by dot-separated path.
- Example: `loadNotesValue('profile.mama.is_parent', plugin)` → `true`
- Handles nested paths
- Returns null on error

#### parseCookie(cookieHeader)
Parses cookie string to object.
- Example: `parseCookie('user_id=lubo; session=abc')` → `{ user_id: 'lubo', session: 'abc' }`

## Usage Examples

### Example 1: Admin Access (Header)
```bash
curl -X POST http://localhost:7777/api/command \
  -H "Content-Type: application/json" \
  -H "X-User-ID: lubo" \
  -d '{"input": "zapni svetlo"}'
```
**Flow:**
1. `resolveUserRole()` called with ctx.actor = "lubo"
2. Checks rule: `"header.X-User-ID in admins_list"`
3. Loads `admins_list` from notes → `['lubo', 'admin', 'root']`
4. Checks if "lubo" in list → **true**
5. Returns role: **'admin'**
6. Router filters domains: my-smarthome, my-intranet, general (all allowed)

### Example 2: Parent Access (Profile)
```bash
curl -X POST http://localhost:7777/api/command \
  -H "Content-Type: application/json" \
  -H "X-User-ID: mama" \
  -d '{"input": "zmeň heslo wifi"}'
```
**Flow:**
1. `resolveUserRole()` called with ctx.actor = "mama"
2. Skips admin rules (no match)
3. Checks rule: `"global_notes.profile.${actor}.is_parent == true"`
4. Replaces ${actor} → `"global_notes.profile.mama.is_parent == true"`
5. Loads `profile.mama.is_parent` from notes → `true`
6. Compares true == true → **true**
7. Returns role: **'parent'**
8. Router filters domains: my-smarthome, my-intranet, general (all allowed)

### Example 3: Kid Access (Profile - Filtered)
```bash
curl -X POST http://localhost:7777/api/command \
  -H "Content-Type: application/json" \
  -H "X-User-ID: danka" \
  -d '{"input": "zapni svetlo"}'
```
**Flow:**
1. `resolveUserRole()` called with ctx.actor = "danka"
2. Skips admin rules (no match)
3. Skips parent rules (no match)
4. Skips guest rules (no match)
5. Checks rule: `"global_notes.profile.${actor}.is_kid == true"`
6. Loads `profile.danka.is_kid` from notes → `true`
7. Returns role: **'kid'**
8. Router filters domains: only 'general' allowed (my-smarthome, my-intranet denied)

### Example 4: Guest Access (IP - Filtered)
```bash
curl -X POST http://localhost:7777/api/command \
  -H "Content-Type: application/json" \
  -d '{"input": "zapni svetlo"}'
```
**Flow:**
1. `resolveUserRole()` called with no actor (from IP)
2. Skips admin rules (no match)
3. Skips parent rules (no match)
4. Checks rule: `"ip in guest_cidr"`
5. Gets IP from req.ip → `192.168.1.100`
6. Loads `guest_cidr` from notes → `['192.168.1.0/24']`
7. Checks IP in CIDR → **true**
8. Returns role: **'guest'**
9. Router filters domains: only 'general' allowed

## Testing

### Setup Test Data
```bash
# 1. Create admins list
bash test/setup-rbac-test-data.sh

# Or manually:
sqlite3 vectors.db "INSERT INTO notes (key, value, actor) 
  VALUES ('admins_list', '[\"lubo\",\"admin\",\"root\"]', 'system');"

sqlite3 vectors.db "INSERT INTO notes (key, value, actor) 
  VALUES ('profile.mama.is_parent', 'true', 'system');"

sqlite3 vectors.db "INSERT INTO notes (key, value, actor) 
  VALUES ('profile.danka.is_kid', 'true', 'system');"
```

### Run Tests
```bash
bash test/test-rbac-roles.sh
```

### Expected Results
- **Admin (X-User-ID: lubo)** → Can access all domains
- **Parent (X-User-ID: mama)** → Can access all domains
- **Kid (X-User-ID: danka)** → Only 'general' domain
- **Guest (no header)** → Only 'general' domain

## Security Considerations

1. **Default to Guest** - Unknown users get minimal access
2. **Order Matters** - Roles evaluated in order (admin first, kid last)
3. **Hash Sensitive Data** - Consider hashing user IDs in logs
4. **CIDR Validation** - Validate CIDR ranges to prevent bypass
5. **Cookie Security** - Use HttpOnly, Secure flags in production
6. **Notes Access** - Ensure notes plugin has proper access controls

## Troubleshooting

### Role not detected
- Check if rule data exists in global_notes
- Verify actor ID matches profile key
- Check request headers/cookies are sent correctly
- Enable debug logging in role-resolver.mjs

### Wrong domain access
- Verify policies.domains configuration
- Check enforcement is "pre_filter"
- Ensure router calls rbac.filterDomains()

### Performance issues
- Cache role resolution results per session
- Use Redis for high-traffic scenarios
- Pre-load frequently accessed lists

## Future Enhancements

1. **Session-based caching** - Cache role per session ID
2. **JWT support** - Decode JWT tokens for role claims
3. **LDAP integration** - Query LDAP for group membership
4. **Rate limiting** - Per-role rate limits
5. **Audit logging** - Log all access attempts with roles
