# OpenWrt Adapter - Generické inštrukcie

## Popis
Univerzálny adapter pre OpenWrt routery. Poskytuje základné systémové operácie cez SSH pomocou štandardných OpenWrt nástrojov (`ubus`, `uci`, `opkg`).

## Generické operácie (SSH)

### Systémové informácie
- `system_info` - Informácie o systéme (model, verzia, hostname, atď.)
  - Volá: `ssh root@host 'ubus call system board'`
  - Vracia: JSON s detailmi o routeri
  
### Sieťové rozhrania
- `network_interface_status` - Stav sieťového rozhrania
  - Volá: `ssh root@host 'ubus call network.interface.<interface> status'`
  - Parametre: `interface` (string, default: "lan")
  - Vracia: JSON so stavom rozhrania (IP, gateway, DNS, atď.)

### UCI konfigurácia
- `uci_show` - Zobrazenie UCI konfigurácie
  - Volá: `ssh root@host 'uci show <section>'`
  - Parametre: `section` (string) - napr. "network", "system", "wireless"
  - Vracia: Aktuálna konfigurácia sekcie
  
- `uci_get` - Získať konkrétnu hodnotu z UCI
  - Volá: `ssh root@host 'uci get <path>'`
  - Parametre: `path` (string) - napr. "system.@system[0].hostname"
  - Vracia: Hodnota konfiguračného parametra

- `uci_set` - Nastaviť hodnotu v UCI a commitnúť
  - Volá: `ssh root@host "uci set <path>=<value> && uci commit <section> && /etc/init.d/<service> reload"`
  - Parametre: 
    - `path` (string) - napr. "system.@system[0].hostname"
    - `value` (string)
    - `section` (string) - napr. "system"
    - `service` (string, optional) - napr. "system", "network"
  - **VŽDY vyžaduje potvrdenie od používateľa!**

### Správa balíčkov
- `opkg_list` - Zoznam nainštalovaných balíčkov
  - Volá: `ssh root@host 'opkg list-installed'`
  
- `opkg_update` - Aktualizovať zoznam dostupných balíčkov
  - Volá: `ssh root@host 'opkg update'`
  - **Upozornenie**: Vyžaduje dostatok miesta v úložisku!

- `opkg_install` - Nainštalovať balíček
  - Volá: `ssh root@host 'opkg update && opkg install <package>'`
  - Parametre: `package` (string)
  - **VŽDY vyžaduje potvrdenie od používateľa!**
  - **Upozornenie**: Kontroluj dostupné miesto pred inštaláciou!

### Semantic mapping
- `semantic_map` - Vyhľadávanie pomocou lexikonu a embeddings
  - Používa: `lexicon.yaml` a `semantic.index.sqlite`
  - Parametre: `query` (string), `top_k` (integer, default: 5)
  - Využitie: Mapovanie prirodzeného jazyka na technické identifikátory

## SSH konfigurácia

Každá inštancia musí definovať:
```yaml
connection:
  ssh:
    host: "${OPENWRT_HOST}"
    user: "root"
    key_path: "./ssh_key"
    timeout_ms: 20000
    # insecure_hostkey: false  # Default: strict host key checking
```

> **⚠️ BEZPEČNOSTNÉ UPOZORNENIE**: \
> Predvolené je `StrictHostKeyChecking=yes` (bezpečné). \
> Nastavenie `insecure_hostkey: true` vypína overovanie SSH host key a je určené **len pre troubleshooting**. \
> **NIKDY** nepoužívajte v produkcii ani mimo dôveryhodnej LAN siete. \
> Pre produkciu vždy nakonfigurujte `known_hosts_file` s platným otlačkom servera.

## SSH Connection Options (pre spolehlivé skripty)

Pre batch režim a spoľahlivé pripojenie používaj:
```bash
ssh -o BatchMode=yes \
    -o ConnectTimeout=5 \
    -o StrictHostKeyChecking=no \
    -o UserKnownHostsFile=/dev/null \
    -i <key_path> \
    root@<host> '<command>'
```

**Dôležité parametre**:
- `BatchMode=yes` - Neinteraktívny režim (žiadne prompt-y)
- `ConnectTimeout=5` - Timeout 5 sekúnd pre pripojenie
- `StrictHostKeyChecking=no` - Nepýtať sa na neznámy host
- `UserKnownHostsFile=/dev/null` - Neukladať known_hosts

## Mapovanie na prirodzený jazyk

- "systémové info", "verzia routera", "model" → `system_info`
- "stav siete", "IP adresa", "gateway" → `network_interface_status`
- "konfigurácia", "nastavenia" → `uci_show`
- "zmeň hostname", "nastav [parameter]" → `uci_set` (vyžaduje potvrdenie!)
- "nainštaluj [balíček]" → `opkg_install` (vyžaduje potvrdenie!)

## Bezpečnostné pravidlá

1. **UCI zmeny (`uci_set`)**:
   - VŽDY vypýtaj potvrdenie pred vykonaním
   - Po vykonaní potvrď akciu používateľovi
   - Upozorni na možné dopady (reštart služby, výpadok pripojenia, atď.)

2. **Inštalácia balíčkov (`opkg_install`)**:
   - VŽDY vypýtaj potvrdenie
   - Upozorni na potrebu miesta v úložisku
   - Po inštalácii potvrď úspech

3. **Chybové stavy**:
   - SSH nedostupný → oznám používateľovi "Router nie je dostupný..."
   - Timeout → "Čakanie na router vypršalo..."
   - NEZOBRAZUJ technické detaily (ECONNREFUSED, BatchMode, atď.)

## Rozšíriteľnosť

Inštancie môžu:
- **Pridať** vlastné operácie (napr. HTTP API, vlastné skripty)
- **Zakázať** generické operácie (nezahrnúť v `ops` sekcii)
- **Prepísať** správanie cez vlastné inštrukcie
- **Pridať** vlastné SSH skripty do `instances/<name>/scripts/`
