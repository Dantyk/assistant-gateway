# Multi-User & Dynamic IP Scenarios

## Problém 1: Viacerí užívatelia na jednom PC

**Situácia:** Na jednom počítači sa prihlasujú viacerí užívatelia (Windows/Linux multi-user).

**Riešenie: Cookie-based Session má prioritu nad IP-SSO**

### Ako to funguje?

```
Priorita autentifikácie:
1. 🍪 Cookie (user_id) ← NAJVIAC
2. 🌐 IP-to-user mapping
3. 👤 Manual login
```

### Príklad flow:

```javascript
// PC: 192.168.1.74 (IP mapping: "lubo")

// Scenár A: Lubo sa prihlási
// → Cookie: user_id=lubo
// → Actor: "lubo" (z cookie, ignoruje IP)

// Scenár B: Daniel sa prihlási na rovnakom PC
// → Cookie: user_id=daniel
// → Actor: "daniel" (z cookie, ignoruje IP)

// Scenár C: Nikto nie je prihlásený
// → Žiadna cookie
// → IP: 192.168.1.74 → "lubo" (IP-SSO fallback)
```

### UI workflow:

1. **Načítaj aktuálneho užívateľa:**
   ```javascript
   const res = await fetch('/api/whoami');
   const { user, authMethod } = await res.json();
   // authMethod: "cookie" | "ip-sso" | "unknown"
   ```

2. **Ak je `authMethod === "unknown"` → zobraz login**
3. **Ak je `authMethod === "cookie"` → zobraz "Switch user" tlačidlo**
4. **Ak je `authMethod === "ip-sso"` → "Prihlásený ako {user} (automaticky)"**

### Implementácia "Switch User":

```javascript
// Odstrániť cookie a znovu načítať
function switchUser() {
  document.cookie = "user_id=; path=/; max-age=0"; // Zmaž cookie
  location.reload(); // Reload → IP-SSO fallback alebo login
}

// Alebo zobraz login formulár
function showLoginDialog() {
  const username = prompt("Zadaj užívateľské meno:");
  if (username) {
    document.cookie = `user_id=${username}; path=/; max-age=31536000`;
    location.reload();
  }
}
```

---

## Problém 2: Mobil s dynamickou IP/MAC

**Situácia:** Mobil mení MAC adresu (privacy feature) → dostane novú IP z DHCP.

**Riešenie: Persistent Cookie + Device Fingerprint**

### Stratégia 1: Persistent Cookie (najjednoduchšie)

```javascript
// Pri prvom prihlásení nastav long-lived cookie
document.cookie = "user_id=danka; path=/; max-age=31536000"; // 1 rok

// Cookie prežije zmenu IP/MAC
// Funguje aj po reštarte browsera
```

**Výhody:**  
✅ Jednoduché  
✅ Funguje naprieč IP zmenami  
✅ Prežije reštart zariadenia

**Nevýhody:**  
❌ Ak užívateľ zmaže cookies → musí sa znovu prihlásiť  
❌ Neplatí v inkognito mode

### Stratégia 2: Device Fingerprint (pokročilé)

Vytvor unikátny identifikátor zariadenia:

```javascript
async function getDeviceFingerprint() {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.textBaseline = 'top';
  ctx.font = '14px Arial';
  ctx.fillText('Device ID', 2, 2);
  
  const fingerprint = {
    canvas: canvas.toDataURL(),
    screen: `${screen.width}x${screen.height}`,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    language: navigator.language,
    platform: navigator.platform,
    userAgent: navigator.userAgent
  };
  
  // Hash to unique ID
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(fingerprint))
  );
  
  return Array.from(new Uint8Array(hash))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

// Použitie
const deviceId = await getDeviceFingerprint();
document.cookie = `device_id=${deviceId}; path=/; max-age=31536000`;
```

**Backend: Map device_id → user**

```sql
-- V global_notes
INSERT INTO notes (key, value, updated_at) VALUES (
  'device_to_user_map',
  '{"abc123def456": "danka", "789xyz": "mama"}',
  strftime('%s', 'now')
);
```

```javascript
// V server.mjs
const deviceId = req.cookies?.device_id;
if (deviceId) {
  const deviceMap = await loadDeviceToUserMap(notesPlugin);
  const user = deviceMap[deviceId];
  if (user) {
    actor = user;
  }
}
```

**Výhody:**  
✅ Funguje naprieč IP/MAC zmenami  
✅ Prežije zmazu cookies (ak sa device ID uloží aj do localStorage)  
✅ Unikátne pre zariadenie

**Nevýhody:**  
❌ Zložitejšie  
❌ Privacy concerns (fingerprinting)

### Stratégia 3: DHCP Client Identifier (best for home network)

Na OpenWrt routeri nastav **Client ID → Static IP**:

```bash
# V OpenWrt → Network → DHCP and DNS
# Namiesto MAC adresy použi Client ID

# Android/iOS posiela Device Name ako Client ID
# Napr: "Danka's iPhone" → 192.168.1.10
```

**Výhody:**  
✅ Funguje aj keď sa MAC mení  
✅ Automatické  
✅ Centrálne spravované

**Nevýhody:**  
❌ Vyžaduje OpenWrt/DD-WRT router  
❌ Nie všetky zariadenia posielajú Client ID

---

## Odporúčaná konfigurácia

### Konfigurácia v `config/assistant.yaml`:

```yaml
auth:
  # Multi-tier authentication priority
  actor_resolution:
    order:
      - "cookie.user_id"      # 1. Cookie (highest priority)
      - "header.X-Device-ID"  # 2. Device fingerprint
      - "ip"                  # 3. IP-SSO (fallback)
  
  # IP-to-user mapping (fallback for unknown devices)
  ip_to_user_map:
    "192.168.1.74": "lubo"     # Desktop (static IP)
    "192.168.1.100": "daniel"  # Laptop (static IP)
  
  # CIDR ranges for guest networks
  ip_cidr_to_user:
    - cidr: "192.168.1.200/29"
      user: "guest"
  
  # Device fingerprint mapping (for mobile devices)
  device_to_user_map_key: "device_to_user_map"  # Key in global_notes
  
  # Cookie settings
  cookie:
    name: "user_id"
    max_age: 31536000  # 1 year
    http_only: false   # Allow JS access
    secure: false      # Set to true in production (HTTPS)
    same_site: "lax"
```

### UI Component (Login Dialog):

```html
<!-- Login Dialog -->
<div id="login-dialog" style="display: none;">
  <h2>Prihlásenie</h2>
  <p>Vyberte užívateľa alebo sa prihláste:</p>
  
  <div id="quick-users">
    <button onclick="login('lubo')">👨 Ľubo</button>
    <button onclick="login('daniel')">👦 Daniel</button>
    <button onclick="login('mama')">👩 Mama</button>
    <button onclick="login('danka')">👧 Danka</button>
  </div>
  
  <div>
    <input type="text" id="custom-username" placeholder="Iné meno...">
    <button onclick="loginCustom()">Prihlásiť</button>
  </div>
</div>

<script>
async function checkAuth() {
  const res = await fetch('/api/whoami');
  const data = await res.json();
  
  if (data.requiresLogin) {
    document.getElementById('login-dialog').style.display = 'block';
  } else {
    showWelcome(data.user, data.authMethod);
  }
}

function login(username) {
  document.cookie = `user_id=${username}; path=/; max-age=31536000`;
  location.reload();
}

function loginCustom() {
  const username = document.getElementById('custom-username').value;
  if (username) {
    login(username);
  }
}

function logout() {
  document.cookie = "user_id=; path=/; max-age=0";
  location.reload();
}

// Check auth on page load
checkAuth();
</script>
```

---

## Test Scenáre

### Test 1: Viacerí užívatelia na PC

```bash
# 1. Lubo sa prihlási
curl -c cookies.txt -X POST http://assistant/api/whoami
# → Vytvorí cookie: user_id=lubo

# 2. Daniel použije rovnaký PC
curl -b cookies.txt -X POST http://assistant/api/whoami
# → Stále Lubo (cookie prežije)

# 3. Daniel sa odhlási a prihlási
curl -X GET http://assistant/api/logout
curl -c cookies-daniel.txt ...
# → Nová cookie: user_id=daniel
```

### Test 2: Mobil s dynamickou IP

```bash
# 1. Danka sa prihlási z IP 192.168.1.50
curl -c danka-mobile.txt -X POST ... --header "X-Device-ID: abc123"
# → Cookie: user_id=danka
# → Device-ID: abc123 → uložené do device_to_user_map

# 2. Mobil dostane novú IP (192.168.1.75) po reštarte
curl -b danka-mobile.txt -X POST ... --header "X-Device-ID: abc123"
# → Cookie: user_id=danka (stále platná)
# → IP zmenená, ale nepoužíva sa (cookie má prioritu)

# 3. Cookie vymazaná (napr. private browsing)
curl -X POST ... --header "X-Device-ID: abc123"
# → Žiadna cookie
# → Device-ID: abc123 → "danka" (z device_to_user_map)
# → Fallback úspešný!
```

---

## Bezpečnostné odporúčania

1. ✅ **HttpOnly cookies** v produkcii (ochrana proti XSS)
2. ✅ **Secure flag** pri HTTPS
3. ✅ **SameSite=Strict** pre CSRF ochranu
4. ✅ **Device fingerprint hashing** (SHA-256)
5. ✅ **Rate limiting** na `/api/whoami` endpoint
6. ✅ **Audit log** všetkých prihlásení

---

## Záver

**Odporúčaná stratégia:**

1. **Desktop/Laptop:** Cookie-based session (switch user možnosť)
2. **Mobile:** Cookie + Device Fingerprint fallback
3. **Unknown device:** IP-SSO → Manual login

**Priorita:**  
`Cookie > Device-ID > IP-SSO > Manual Login`

Tento prístup pokrýva všetky scenáre a poskytuje najlepší UX s bezpečnosťou.
