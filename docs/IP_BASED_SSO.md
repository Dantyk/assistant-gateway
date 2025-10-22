# IP-based Single Sign-On (SSO) Security

## Problém
Aktuálne môže užívateľ v prehliadači vybrať ľubovoľného užívateľa bez overenia identity. To je bezpečnostný problém.

## Riešenie: IP-based SSO

Systém automaticky pridelí užívateľa na základe **IP adresy**, z ktorej sa pripája.

### Ako to funguje?

1. **Užívateľ sa pripojí** z adresy napr. `192.168.1.74`
2. **Server načíta IP-to-user mapu** z `config/assistant.yaml`
3. **Automaticky pridelí užívateľa** podľa IP
4. **UI zobrazí** aktuálneho užívateľa (read-only, nedá sa meniť)

### Konfigurácia (config/assistant.yaml)

```yaml
auth:
  # Statické mapovanie IP → užívateľ
  ip_to_user_map:
    "192.168.1.74": "lubo"       # Ľubo's desktop
    "192.168.1.100": "daniel"    # Daniel's laptop
    "192.168.1.101": "mama"      # Mama's tablet
    "192.168.1.10": "danka"      # Danka's phone
  
  # CIDR range mapovanie (pre dynamické IP)
  ip_cidr_to_user:
    - cidr: "192.168.1.200/29"   # Range 192.168.1.200-207
      user: "guest"              # Všetci v tomto range = guest
    - cidr: "10.0.0.0/24"
      user: "visitor"
```

### Dynamické mapovanie (global_notes)

Pre dynamické pridelenie (napr. cez DHCP):

```sql
-- Vytvor dynamickú mapu v global_notes
INSERT INTO notes (key, value, updated_at) VALUES (
  'ip_to_user_map',
  '{"192.168.1.75": "katka", "192.168.1.76": "tato"}',
  strftime('%s', 'now')
);
```

Server skontroluje v tomto poradí:
1. **Static mappings** z `config/assistant.yaml` (rýchle)
2. **CIDR ranges** z `config/assistant.yaml` (pre rozsahy)
3. **Dynamic mappings** z `global_notes` (pre runtime zmeny)

### Výhody

✅ **Žiadne manuálne prihlasovanie** - automatická identifikácia  
✅ **Bezpečné** - užívateľ nemôže podvrhnúť identitu  
✅ **Jednoduché** - stačí pripojiť zariadenie k sieti  
✅ **Flexibilné** - podporuje statické aj dynamické mapovanie

### Limitácie

❌ **Vyžaduje statické IP** - alebo DHCP rezerváciu  
❌ **Zdieľané zariadenia** - jedno zariadenie = jeden užívateľ  
❌ **NAT/proxy** - všetci za NAT majú rovnakú IP

### Alternatívne riešenia

#### 1. MAC Address SSO (najlepšie pre Wi-Fi)

Vyžaduje prístup k OpenWrt routeru:

```javascript
// V OpenWrt adaptéri
async function getUserFromMAC(mac) {
  // Načítaj DHCP leases
  const leases = await ssh.exec('cat /tmp/dhcp.leases');
  // Mapuj MAC → IP → user
  return userFromLease(leases, mac);
}
```

**Výhody:**  
✅ Funguje aj s DHCP (dynamické IP)  
✅ Unikátna identifikácia zariadenia

**Nevýhody:**  
❌ Vyžaduje SSH prístup k routeru  
❌ MAC sa dá spoofnúť

#### 2. OAuth2/OpenID Connect

Pre produkčné nasadenie s viacerými užívateľmi:

```yaml
auth:
  oauth:
    provider: "google"  # alebo keycloak, auth0
    client_id: "${OAUTH_CLIENT_ID}"
    client_secret: "${OAUTH_CLIENT_SECRET}"
    redirect_uri: "https://assistant.example.com/callback"
```

**Výhody:**  
✅ Industry standard  
✅ Multi-factor authentication  
✅ Centrálna správa užívateľov

**Nevýhody:**  
❌ Zložitejšie na nastavenie  
❌ Vyžaduje internet pre overen

ie

#### 3. Certifikáty (mTLS)

Pre maximálnu bezpečnosť:

```javascript
// Express middleware
app.use((req, res, next) => {
  const cert = req.socket.getPeerCertificate();
  if (cert && cert.subject) {
    req.user = cert.subject.CN; // Common Name = username
  }
  next();
});
```

**Výhody:**  
✅ Najvyššia bezpečnosť  
✅ Zero-trust architecture

**Nevýhody:**  
❌ Zložité na nastavenie  
❌ Vyžaduje správu certifikátov

## Odporúčanie pre domáce nasadenie

**Pre domácu sieť odporúčam IP-based SSO + DHCP rezervácie:**

1. **Nastav DHCP rezervácie** v routeri (OpenWrt):
   ```bash
   # V OpenWrt → Network → DHCP and DNS → Static Leases
   # MAC: 00:11:22:33:44:55 → IP: 192.168.1.74 → Name: lubo-desktop
   ```

2. **Nastav IP-to-user mapu** v `config/assistant.yaml`

3. **Hotovo!** Každé zariadenie automaticky dostane svojho užívateľa

### UI zmeny (zablokovať manuálny výber)

V `public/index.html` a `public/app.js`:

```javascript
// Zisti užívateľa z IP (server-side)
const response = await fetch('/api/whoami');
const { user } = await response.json();

// Zobraz v UI (read-only)
document.getElementById('current-user').textContent = user;
document.getElementById('user-selector').disabled = true;
```

## Príklad flow

```
1. Užívateľ otvorí http://assistant-gateway
   ├─ Browser → Server (IP: 192.168.1.74)
   │
2. Server resolvuje IP → user
   ├─ Kontrola static map: 192.168.1.74 → "lubo" ✅
   ├─ Actor = "lubo"
   ├─ Role = "admin" (z admins_list)
   │
3. Server vráti stránku
   ├─ UI zobrazí: "Prihlásený ako: Ľubo (admin)"
   ├─ User selector: disabled
   │
4. Užívateľ zadá príkaz
   ├─ Actor: lubo
   ├─ Role: admin
   ├─ Domains: my-smarthome, my-intranet, general
   ├─ Execute ✅
```

## Testing

```bash
# Test z rôznych IP adries
curl -X POST http://assistant-gateway/api/command \
  -H "Content-Type: application/json" \
  -H "X-Forwarded-For: 192.168.1.74" \
  -d '{"input": "zapni svetlo"}'

# Očakávaný output v logoch:
# 👤 [ORCHESTRATE] Initial actor: ::ffff:192.168.1.74
# 🔐 [IP-SSO] Resolved user from IP 192.168.1.74: lubo
# 👤 [ORCHESTRATE] Final actor: lubo
# 🔐 [ORCHESTRATE] Resolved role: admin
```

## Bezpečnostné odporúčania

1. ✅ **Používaj HTTPS** v produkcii (Let's Encrypt)
2. ✅ **Firewall** - povoľ prístup len z lokálnej siete
3. ✅ **Rate limiting** - chráň proti brute force
4. ✅ **Audit log** - zaznamenávaj všetky príkazy s actor+IP
5. ✅ **Regular updates** - aktualizuj závislosti (npm audit)

## Záver

**IP-based SSO je ideálne riešenie pre domácu sieť**, kde:
- Máš kontrolu nad DHCP serverom
- Každé zariadenie má statickú IP
- Nepotrebuješ komplexné OAuth/LDAP

Pre produkčné nasadenie mimo domácej siete odporúčam OAuth2 + mTLS.
