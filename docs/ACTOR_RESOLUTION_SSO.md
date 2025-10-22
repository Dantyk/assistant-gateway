# Actor Resolution & SSO Strategies

## Prehľad
Systém podporuje viaceré spôsoby identifikácie užívateľov (actors) pre RBAC a personalizáciu.

## Aktuálne implementované metódy

### 1. **Cookie-based (Odporúčané pre web UI)** ✅
**Status:** Plne funkčné

**Použitie v prehliadači:**
```javascript
// Manuálne nastavenie v DevTools konzole
document.cookie = "user_id=lubo; path=/; max-age=31536000";

// Alebo použiť dropdown v UI (už implementované)
// Automaticky sa uloží do cookie + localStorage
```

**Vlastnosti:**
- ✅ Jednoduché na použitie
- ✅ Perzistentné (1 rok)
- ✅ Funguje vo všetkých prehliadačoch
- ⚠️ Nie je bezpečné bez HTTPS
- ⚠️ Užívateľ môže cookie vymazať

**Server čítanie:**
```javascript
const userId = req.cookies?.user_id || parseCookie(req.headers.cookie).user_id;
```

---

### 2. **HTTP Header (X-User-ID)** ✅
**Status:** Plne funkčné

**Použitie:**
```bash
curl -H "X-User-ID: lubo" http://localhost:7777/api/command
```

**Vlastnosti:**
- ✅ Ideálne pre API clients
- ✅ Jednoduché na testovanie
- ⚠️ Nie je dostupné v bežnom prehliadači (bez proxy)

---

### 3. **IP-based (Guest fallback)** ✅
**Status:** Plne funkčné

**Konfigurácia** (`config/assistant.yaml`):
```yaml
auth:
  roles:
    - id: "guest"
      members_from: ["ip in guest_cidr"]
```

**Notes data** (`guest_cidr`):
```json
["192.168.1.0/24", "10.0.0.0/8"]
```

**Vlastnosti:**
- ✅ Automatická identifikácia bez užívateľskej interakcie
- ✅ Vhodné pre RBAC filtering (guest má obmedzený prístup)
- ⚠️ Nie je personalizované (všetci z rovnakej siete = guest)
- ⚠️ IP adresy sa môžu meniť (DHCP)

---

## Plánované/Možné rozšírenia

### 4. **MAC Address-based** 🔜 (Odporúčané pre domácu sieť)
**Status:** Navrhované

**Prečo MAC namiesto IP:**
- MAC adresa je unikátna pre zariadenie
- Nemení sa pri DHCP lease
- Identifikuje konkrétne zariadenie (mobil, notebook, tablet)

**Implementačný plán:**

#### A) **Reverse MAC lookup cez OpenWrt**
```javascript
// V server.mjs orchestrate()
const clientIP = req.ip || req.socket.remoteAddress;

// Call OpenWrt to get MAC from ARP table
const macResult = await dispatchToolCall({
  plugin: 'openwrt',
  instance: 'standardweb',  // or kidsweb
  op: 'net_get_mac_from_ip',
  args: { ip: clientIP }
}, cfg);

const mac = macResult?.mac; // e.g., "aa:bb:cc:dd:ee:ff"
```

**Nová operácia v OpenWrt adapter:**
```javascript
// src/plugins/openwrt/openwrt-adapter.mjs
if (op === 'net_get_mac_from_ip') {
  const ip = args.ip;
  const cmd = `ip neigh show ${ip} | awk '{print $5}'`;
  const mac = await runSSH(cmd);
  return { ok: true, mac: mac.trim() };
}
```

#### B) **MAC → User mapping v notes**
```sql
-- notes database
INSERT INTO notes (key, value, updated_at) 
VALUES ('mac_to_user.aa:bb:cc:dd:ee:ff', '"lubo"', strftime('%s', 'now'));

INSERT INTO notes (key, value, updated_at) 
VALUES ('mac_to_user.11:22:33:44:55:66', '"mama"', strftime('%s', 'now'));
```

#### C) **Auth config extension**
```yaml
# config/assistant.yaml
auth:
  roles:
    - id: "admin"
      members_from: 
        - "header.X-User-ID in admins_list"
        - "cookie.user_id in admins_list"
        - "mac_address in admin_macs"  # 🆕 NEW
```

**Actor resolution priority:**
```javascript
// src/server.mjs resolveActor()
function resolveActor(req, order) {
  // 1. Explicit header
  if (req.headers['x-user-id']) return req.headers['x-user-id'];
  
  // 2. Cookie
  const cookies = parseCookie(req.headers.cookie);
  if (cookies.user_id) return cookies.user_id;
  
  // 3. MAC lookup (if available) 🆕
  const mac = req.headers['x-client-mac']; // Set by reverse proxy or middleware
  if (mac) {
    const user = await loadNotesValue(`mac_to_user.${mac}`, notesPlugin);
    if (user) return user;
  }
  
  // 4. IP fallback
  return req.ip || req.socket.remoteAddress || 'unknown';
}
```

**Vlastnosti MAC-based:**
- ✅ Automatická identifikácia bez UI
- ✅ Perzistentná (MAC sa nemení)
- ✅ Zariadenie-špecifická
- ✅ Funguje aj keď sa IP zmení (DHCP)
- ⚠️ Vyžaduje OpenWrt call (latencia ~200ms)
- ⚠️ Nefunguje pre hosťov mimo siete

---

### 5. **OAuth2/OIDC SSO** 🔜 (Pre produkciu)
**Status:** Budúce rozšírenie

**Použitie:**
- Google/Microsoft/GitHub login
- Authentik/Keycloak/Auth0
- JWT tokens

**Implementácia:**
```javascript
// Middleware pre JWT validation
app.use((req, res, next) => {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (token) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      req.user = decoded.sub; // user ID from JWT
      req.role = decoded.role;
    } catch {}
  }
  next();
});
```

---

### 6. **Device Fingerprinting** 🔜
**Status:** Experimentálne

**Princíp:**
- Canvas fingerprint
- WebGL fingerprint
- Audio fingerprint
- User-Agent + Screen + Timezone hash

**Client-side:**
```javascript
// public/app.js
async function getDeviceFingerprint() {
  const fp = await import('https://cdn.jsdelivr.net/npm/@fingerprintjs/fingerprintjs@3');
  const fpAgent = await fp.load();
  const result = await fpAgent.get();
  return result.visitorId;
}

// Send with requests
fetch('/api/command', {
  headers: {
    'X-Device-FP': await getDeviceFingerprint()
  }
});
```

**Vlastnosti:**
- ✅ Funguje bez cookies
- ✅ Perzistentné naprieč session
- ⚠️ Nie je 100% spoľahlivé
- ⚠️ Privacy concerns
- ⚠️ Môže sa zmeniť pri update prehliadača

---

## Odporúčania pre tvoj use case

### Pre domácu sieť (aktuálne):
**Kombinovaný prístup:**

1. **Web UI (prehliadač):**
   - ✅ **Cookie** (user_id) – už implementované
   - Dropdown na výber užívateľa
   - Auto-save do localStorage

2. **API clients:**
   - ✅ **X-User-ID header** – už implementované
   - Pre testovacie scripty a automatizáciu

3. **Fallback:**
   - ✅ **IP → guest role** – už implementované
   - Pre neidentifikovaných užívateľov

### Pre budúcnosť:
4. **MAC-based auto-detection:**
   - Implementovať `net_get_mac_from_ip` v OpenWrt adaptere
   - `mac_to_user.*` mapping v notes
   - Middleware pre MAC lookup
   - Priority: Cookie > MAC > IP

---

## Implementačné kroky pre MAC-based SSO

### Krok 1: Rozšír OpenWrt adapter
```javascript
// src/plugins/openwrt/openwrt-adapter.mjs
if (op === 'net_get_mac_from_ip') {
  const ip = args.ip;
  const cmd = `ip neigh show ${ip} | grep -o '[0-9a-f:]*' | head -1`;
  const stdout = await runSSH(instanceConfig, cmd);
  const mac = stdout.trim().toLowerCase();
  return { ok: true, mac, ip };
}
```

### Krok 2: Middleware v serveri
```javascript
// src/server.mjs
async function enrichRequestWithMAC(req) {
  const ip = req.ip || req.socket.remoteAddress;
  if (!ip || ip === '127.0.0.1') return;
  
  try {
    const result = await dispatchToolCall({
      plugin: 'openwrt',
      instance: 'standardweb',
      op: 'net_get_mac_from_ip',
      args: { ip }
    }, cfg);
    
    if (result?.ok && result.mac) {
      req.headers['x-client-mac'] = result.mac;
    }
  } catch (error) {
    console.warn('[MAC lookup] Failed:', error.message);
  }
}

// Use before orchestrate
app.post('/api/command', async (req, res) => {
  await enrichRequestWithMAC(req);
  // ... rest of handler
});
```

### Krok 3: Rozšír resolveActor
```javascript
// src/server.mjs
function resolveActor(req, order) {
  // Existing logic...
  
  // Add MAC-based lookup
  if (order.includes('mac')) {
    const mac = req.headers['x-client-mac'];
    if (mac) {
      // TODO: load from notes synchronously or cache
      return `mac:${mac}`; // temporary actor ID
    }
  }
  
  return req.ip || 'unknown';
}
```

### Krok 4: Setup tool pre MAC mapping
```bash
#!/bin/bash
# tools/map-device-to-user.sh

MAC=$1
USER=$2

sqlite3 data/instances/notes.db <<SQL
INSERT OR REPLACE INTO notes (key, value, updated_at) 
VALUES ('mac_to_user.${MAC}', '"${USER}"', strftime('%s', 'now'));
SQL

echo "Mapped ${MAC} → ${USER}"
```

**Použitie:**
```bash
./tools/map-device-to-user.sh "aa:bb:cc:dd:ee:ff" "lubo"
./tools/map-device-to-user.sh "11:22:33:44:55:66" "mama"
```

---

## Bezpečnostné úvahy

1. **Cookie Security (HTTPS):**
   - V produkcii použiť `Secure; HttpOnly; SameSite=Strict`
   - Aktuálne: `path=/; max-age=31536000`

2. **MAC Spoofing:**
   - MAC adresy sa dajú falšovať
   - V domácej sieti nízke riziko
   - Pre vyššiu bezpečnosť kombinovať s IP range check

3. **Session Management:**
   - Zvážiť session tokens namiesto perzistentných cookies
   - Implementovať logout funkciu

4. **Rate Limiting:**
   - Per-user/per-IP rate limits
   - Ochrana proti brute-force

---

## Zhrnutie

| Metóda | Status | Use Case | Security | UX |
|--------|--------|----------|----------|-----|
| **Cookie** | ✅ Live | Web UI | ⚠️ Medium | ⭐⭐⭐⭐⭐ |
| **X-User-ID** | ✅ Live | API | ⚠️ Low | ⭐⭐⭐ |
| **IP/CIDR** | ✅ Live | Fallback | ⚠️ Low | ⭐⭐ |
| **MAC** | 🔜 Planned | Auto SSO | ⚠️ Medium | ⭐⭐⭐⭐⭐ |
| **OAuth2** | 🔜 Future | Production | ✅ High | ⭐⭐⭐⭐ |
| **Fingerprint** | 🔜 Experimental | Tracking | ⚠️ Low | ⭐⭐⭐ |

**Odporúčenie pre teraz:** Použiť **Cookie (user_id)** cez dropdown v UI – už je hotové a funguje! 🎉
