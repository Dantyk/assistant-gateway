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
  - Príklad: "koľko času majú deti ešte k dispozícii?"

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
