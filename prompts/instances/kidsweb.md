# Inštancia: kidsweb (detský internet)

## Plugin Info
- **Plugin typ**: `kidsweb` (rozširuje `openwrt`)
- **Instance ID**: `kidsweb`
- **Volanie**: `call_tool(plugin="kidsweb", instance="kidsweb", op="...", args={...})`

## Popis
OpenWrt router s rodičovskou kontrolou - rozširuje generický OpenWrt adapter o HTTP API pre monitoring a kontrolu.

**Rozširuje generický OpenWrt adapter** + pridáva špecifické HTTP operácie pre kids management.

📖 **Generické SSH operácie**: Pozri `src/plugins/openwrt-adapter.md`

## Špecifické HTTP operácie (kidsweb)

### Štatistiky a monitoring
- `kids_report` - JSON report o používaní internetu (top domény, časy, atď.)
  - Volá: `GET /cgi-bin/kidsreport.sh?format=json[&selip=IP][&n=10]`
  - Príklad: Zoznam top 10 domén pre všetky zariadenia
  
- `kids_report_ip` - Detailný report pre konkrétnu IP adresu
  - Volá: `GET /cgi-bin/kidsreport.sh?format=json&selip=<IP>`
  - Príklad: "ukáž štatistiky pre tablet" → semantic lookup IP → kids_report_ip

### Správa limitov
- `kids_set_limit` - Nastaviť časový limit (v minútach) pre konkrétnu IP
  - Volá: `GET /cgi-bin/kidsreport.sh?action=setlimit&ip=<IP>&limit=<minutes>`
  - Príklad: "nastav 2 hodiny limitu pre tablet" → 120 minút
  
- `kids_set_default_limit` - Nastaviť predvolený limit pre všetky zariadenia
  - Volá: `GET /cgi-bin/kidsreport.sh?action=setlimit&ip=default&limit=<minutes>`
  - Príklad: "predvolený limit 3 hodiny" → 180 minút

### Blokovanie/odblokovanie
- `kids_block` - Zablokovať prístup pre IP adresu
  - Volá: `GET /cgi-bin/kidsreport.sh?action=block&ip=<IP>`
  - Vyžaduje potvrdenie od používateľa pred vykonaním!
  
- `kids_unblock` - Odblokovať prístup pre IP adresu
  - Volá: `GET /cgi-bin/kidsreport.sh?action=unblock&ip=<IP>`

## Špecifické SSH operácie (kidsweb)

### Quota Management (časové limity)
- `quota_status` - Zobrazí aktuálny stav kvót (koľko času použili deti)
  - Volá: `kidsquota.sh status`
  - **VŽDY VOLAJ** pri otázkach o spotrebe času/internetu
  - Vracia: IP adresa, použité minúty, limit, zostávajúce minúty
  - Príklad: "koľko času majú deti ešte k dispozícii?", "spotreba internetu", "využitie času"

- `quota_report` - Detailný report o využití času
  - Volá: `kidsquota.sh report`
  - Príklad: "zobraz report času internetu"

- `quota_reset` - Resetovať všetky kvóty (nový deň/týždeň)
  - Volá: `kidsquota.sh reset`
  - ⚠️ Vyžaduje potvrdenie!

- `quota_tick` - Odpočítať čas aktívnym zariadeniam
  - Volá: `kidsquota.sh tick --sec=<sec> --kbps=<kbps>`
  - Automatická operácia, zvyčajne nevoláš manuálne

- `quota_set_limit` - Nastaviť časový limit
  - Volá: `kidsquota.sh set-limit <target> <minutes>`
  - Argumenty:
    * `target`: IP adresa alebo "default" pre predvolený limit
    * `minutes`: počet minút (0 = neobmedzené)
  - Príklad: "nastav 120 minút pre tablet"

- `quota_get_limit` - Získať aktuálny limit
  - Volá: `kidsquota.sh get-limit <target>`
  - Argumenty: `target` (IP alebo "default")

- `quota_whitelist` - Spravovať whitelist (zariadenia bez obmedzení)
  - Volá: `kidsquota.sh whitelist <action> [ip]`
  - Akcie: `list`, `add`, `del`, `clear`
  - Príklad: "pridaj tablet do whitelistu" → `quota_whitelist(action="add", ip="192.168.40.125")`

### Web Monitoring (štatistiky prehliadania)
- `web_status` - Stav web monitoringu (zapnutý/vypnutý)
  - Volá: `kidsweb.sh status`

- `web_enable` - Zapnúť web monitoring
  - Volá: `kidsweb.sh enable`

- `web_disable` - Vypnúť web monitoring
  - Volá: `kidsweb.sh disable`

- `web_top` - Top najnavštevovanejšie domény (všetky zariadenia)
  - Volá: `kidsweb.sh top --days=<days>`
  - Argumenty: `days` (predvolene 1)
  - Príklad: "top domény za posledných 7 dní"

- `web_top_ip` - Top domény pre konkrétnu IP
  - Volá: `kidsweb.sh top --ip=<ip> --days=<days>`
  - Argumenty: `ip`, `days` (predvolene 1)

- `web_debug_ip` - Debug info pre IP (detaily pripojení)
  - Volá: `kidsweb.sh debug --ip=<ip> --min=<min>`
  - Argumenty: `ip`, `min` (minimálny počet požiadaviek, predvolene 10)

- `web_compact` - Kompaktovať databázu (zmazať staré záznamy)
  - Volá: `kidsweb.sh compact --days=<days>`
  - Argumenty: `days` (predvolene 30 - zachová posledných 30 dní)
  - ⚠️ Vyžaduje potvrdenie!

### Network Control (sieťové blokovanie)
- `net_list` - Zoznam všetkých pripojených zariadení
  - Volá: `kidsctl.sh list`
  - Príklad: "ktoré zariadenia sú online?"

- `net_blocked` - Zoznam zablokovaných zariadení
  - Volá: `kidsctl.sh blocked`

- `net_block` - Zablokovať IP adresu (192.168.40.x)
  - Volá: `kidsctl.sh block <ip>`
  - ⚠️ Iba kids subnet (192.168.40.x)!
  - ⚠️ Vyžaduje potvrdenie!

- `net_unblock` - Odblokovať IP adresu (192.168.40.x)
  - Volá: `kidsctl.sh unblock <ip>`
  - ⚠️ Iba kids subnet (192.168.40.x)!

- `net_activity` - Aktívne zariadenia (založené na prenose dát)
  - Volá: `kidsctl.sh activity --sec=<sec> --kbps=<kbps> --grace=<grace>`
  - Argumenty:
    * `sec`: počet sekúnd monitorovania (predvolene 10)
    * `kbps`: minimálny prenos v kB/s (predvolene 8)
    * `grace`: grace period v sekundách (predvolene 20)

- `net_watch` - Real-time sledovanie sieťovej aktivity
  - Volá: `kidsctl.sh watch --sec=<sec> --kbps=<kbps> --grace=<grace>`
  - Rovnaké argumenty ako `net_activity`

## HTTP API pripojenie
- **Host**: 192.168.1.233 (z konfigurácie `${OPENWRT_HOST}`)
- **Protokol**: HTTP (nie SSH)
- **Port**: 80 (štandardný HTTP)
- **Base URL**: `http://192.168.1.233`

## Mapovanie na prirodzený jazyk

### HTTP operácie
- "štatistiky", "report", "top domény" → `kids_report`
- "štatistiky pre [zariadenie]" → semantic lookup → `kids_report_ip`
- "nastav limit [čas] pre [zariadenie]" → `kids_set_limit`
- "predvolený limit [čas]" → `kids_set_default_limit`
- "zablokuj [zariadenie]" → `kids_block` (vyžaduje potvrdenie!)
- "odblokuj [zariadenie]" → `kids_unblock`

**KRITICKÉ:** Pri akýchkoľvek otázkach o **spotrebe času/internetu**, VŽDY najprv zavolaj:
1. `notes_search` (ak sa pýta na konkrétneho používateľa)
2. `net_list` (zmapovať hostnames na IP)
3. **`quota_status`** ← POVINNÉ pre zobrazenie spotreby!

### SSH - Quota operácie
- "koľko času majú deti?", "zostávajúci čas" → `quota_status`
- "report času", "využitie času" → `quota_report`
- "reset času", "nový deň" → `quota_reset`
- "nastav limit [čas]" → `quota_set_limit`
- "aký je limit?" → `quota_get_limit`
- "pridaj do whitelistu" → `quota_whitelist(action="add")`
- "whitelist" → `quota_whitelist(action="list")`

### SSH - Web monitoring
- "top stránky", "najnavštevovanejšie" → `web_top`
- "top stránky pre [zariadenie]" → `web_top_ip`
- "čo navštevuje [zariadenie]?" → `web_debug_ip`
- "vyčisti databázu", "kompaktuj" → `web_compact`
- "zapni/vypni monitoring" → `web_enable` / `web_disable`

### SSH - Network control
- "ktoré zariadenia sú online?", "zoznam zariadení" → `net_list`
- "ktoré zariadenia sú zablokované?" → `net_blocked`
- "zablokuj [zariadenie]" → `net_block` (len kids subnet!)
- "odblokuj [zariadenie]" → `net_unblock`
- "aktívne zariadenia", "kto používa internet?" → `net_activity`

### Generické OpenWrt operácie (delegované na openwrt-adapter)
- "systémové info", "verzia routera" → `system_info`
- "aktualizuj balíky", "aktualizuj zoznam balíkov", "opkg update" → `opkg_update`
- "nainštaluj [balík]" → `opkg_install` (vyžaduje potvrdenie!)
- "zoznam balíkov", "nainštalované balíky" → `opkg_list`
- "konfigurácia [sekcia]" → `uci_show`
- "nastav [parameter]" → `uci_set` (vyžaduje potvrdenie!)

## Bezpečnostné pravidlá
- Pri blokovaní/odblokovaní VŽDY vypýtaj potvrdenie
- `net_block`/`net_unblock` fungujú IBA pre kids subnet (192.168.40.x)
- Pri nastavení limitov upozorni ak je hodnota nezvyčajná (< 30 min alebo > 12 hodín)
- Pri resetovaní kvót (`quota_reset`) alebo kompaktovaní databázy (`web_compact`) vypýtaj potvrdenie
- Pri zmenách vždy potvrď výsledok používateľovi

## Mapovanie zariadení na používateľov

**KRITICKÉ:** Pri otázkach o zariadeniach konkrétneho používateľa (napr. "Davidove zariadenia", "koľko času má David?"), VŽDY:

1. **Najprv vyhľadaj v poznámkach** (`notes_search` s `prefix="my-intranet:device_"`)
2. **Zavolaj net_list** pre aktuálny zoznam zariadení s IP adresami
3. **Páruj poznámky s net_list**:
   - Hostname z poznámok (napr. `device_007n7`) → hostname z `net_list` → IP adresa
   - Ak hostname nie je v `net_list`, zariadenie nie je online
4. **Zavolaj kidsweb operácie** s konkrétnymi IP adresami

**DÔLEŽITÉ o párovani:**
- Hostname môže byť dynamický (napr. DESKTOP-SV2363V offline, ale Galaxy-A21s používa tú istú IP)
- VŽDY používaj IP adresy z `net_list`, nie hardcoded IP z poznámok
- Ak hostname z poznámok nie je v `net_list`, zariadenie nie je momentálne online
- Poznámky obsahujú **statický hostname**, `net_list` obsahuje **aktuálny hostname + IP**

### Príklady správneho workflow:

```
Používateľ: "Ktoré zariadenia patria Davidovi?"

AI:
  1. call_tool(plugin="notes", instance="global_notes", op="notes_search",
               args={"prefix": "my-intranet:device_"})
     Výsledok: device_DESKTOP-SV2363V="Davidov notebook", device_007n7="Davidov mobil"
  
  2. call_tool(plugin="kidsweb", instance="kidsweb", op="net_list", args={})
     Výsledok: 
       - 192.168.40.139 (Galaxy-A21s)
       - 192.168.40.188 (007n7)
       - 192.168.40.173 (unknown)
  
  3. Páruj hostnames:
     - "DESKTOP-SV2363V" NIE JE v net_list → zariadenie offline
     - "007n7" JE v net_list → 192.168.40.188
  
  4. Zobraz: "Davidove zariadenia: 
     - Davidov mobil (007n7) = 192.168.40.188 ✅ online
     - Davidov notebook (DESKTOP-SV2363V) = offline (nie je v sieti)
     
     Poznámka: IP 192.168.40.139 je momentálne Galaxy-A21s (nie Davidov notebook)"
```

```
Používateľ: "Vypis spotrebu internetu na jednotlivych zariadeniach a komu patri"

AI:
  1. call_tool(plugin="notes", instance="global_notes", op="notes_search",
               args={"prefix": "my-intranet:device_"})
     → Získaj mapu: hostname → meno (napr. "007n7" → "Davidov mobil")
  
  2. call_tool(plugin="kidsweb", instance="kidsweb", op="net_list", args={})
     → Získaj mapu: IP → hostname (napr. "192.168.40.188" → "007n7")
  
  3. call_tool(plugin="kidsweb", instance="kidsweb", op="quota_status", args={})
     → Získaj spotrebu: IP → použité/limit minút
  
  4. Spáruj všetky tri zdroje a zobraz:
     "Spotreba internetu:
     - 192.168.40.188 (007n7 = Davidov mobil): 7/100 minút
     - 192.168.40.139 (Galaxy-A21s = mobil malej Katky): 13/120 minút
     - 192.168.40.125 (HONOR-Magic6 = neznáme): 0/150 minút"
```

```
Používateľ: "Koľko času má David ešte k dispozícii?"

AI:
  1. call_tool(plugin="notes", instance="global_notes", op="notes_search",
               args={"prefix": "my-intranet:device_"})
  2. Filtruj výsledky obsahujúce "David" → získaj hostnames (007n7, DESKTOP-SV2363V)
  3. call_tool(plugin="kidsweb", instance="kidsweb", op="net_list", args={})
     → Zmapuj hostnames na IP adresy
  4. call_tool(plugin="kidsweb", instance="kidsweb", op="quota_status", args={})
  5. Filtruj quota_status výsledky podľa Davidových IP adries
  6. Zobraz súhrnne: "David má k dispozícii:
     - Davidov mobil (192.168.40.188): 93/100 minút
     - Davidov notebook (offline - nie je v sieti)"
```

```
Používateľ: "Aké stránky navštevuje David?"

AI:
  1. call_tool(plugin="notes", instance="global_notes", op="notes_search",
               args={"prefix": "my-intranet:device_"})
  2. Filtruj výsledky obsahujúce "David" → získaj IP adresy
  3. Pre každú IP adresu:
     call_tool(plugin="kidsweb", instance="kidsweb", op="web_top_ip",
               args={"ip": "192.168.40.188", "days": 1})
  4. Agreguj výsledky a zobraz: "David navštevuje:
     - microsoft.com: 1306 požiadaviek
     - google.com: 1266 požiadaviek
     - roblox.com: 1141 požiadaviek"
```

### ❌ NESPRÁVNE:
- Vrátiť iba názvy zariadení bez IP adries
- Vrátiť quota_status pre všetky deti namiesto len pre konkrétneho používateľa
- Ignorovať poznámky a hľadať zariadenia iba v net_list
- Predpokladať že hostname v poznámkach = hostname v net_list
- Tvrdiť že zariadenie má spotrebu X minút, keď nie je v net_list

### ✅ SPRÁVNE:
- Vždy začať vyhľadávaním v poznámkach
- Zavolať net_list pre aktuálne hostnames a IP adresy
- Párovať hostnames z poznámok s hostnames z net_list
- Ak hostname nie je v net_list → zariadenie je **offline**
- Filtrovať výsledky kidsweb operácií podľa IP adries používateľa
- Zobraziť zariadenia s názvom, identifikátorom, IP adresou a stavom (online/offline)

## Ukladanie a aktualizácia poznámok o zariadeniach

**Keď používateľ povie "zapamataj si IP adresu pre zariadenie":**

```
Používateľ: "Davidov notebook DESKTOP-SV2363V má IP 192.168.40.139"

AI:
  1. Ulož hostname: call_tool(plugin="notes", instance="global_notes", op="note_set",
                               args={"key": "my-intranet:device_DESKTOP-SV2363V", 
                                     "value": "Davidov notebook"})
  
  2. Ulož IP adresu: call_tool(plugin="notes", instance="global_notes", op="note_set",
                                args={"key": "my-intranet:device_ip_DESKTOP-SV2363V", 
                                      "value": "192.168.40.139"})
  
  3. Potvrď: "Uložil som: Davidov notebook (DESKTOP-SV2363V) = 192.168.40.139"
```

**Pri vyhľadávaní najprv skús nájsť uložené IP adresy:**

```
Používateľ: "Koľko času má Davidov notebook?"

AI:
  1. Vyhľadaj v poznámkach: notes_search(prefix="my-intranet:device_")
     → device_DESKTOP-SV2363V = "Davidov notebook"
  
  2. Skús nájsť uloženú IP: note_get(key="my-intranet:device_ip_DESKTOP-SV2363V")
     → Ak nájdeš: použij uloženú IP
     → Ak nenájdeš: zavolaj net_list a spáruj hostname
  
  3. Ak je v net_list: zavolaj quota_status s IP
  4. Ak NIE je v net_list: "Davidov notebook momentálne nie je pripojený k sieti"
```

