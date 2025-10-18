# Inštancia: kidsweb (detský internet)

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

## HTTP API pripojenie
- **Host**: 192.168.1.233 (z konfigurácie `${OPENWRT_HOST}`)
- **Protokol**: HTTP (nie SSH)
- **Port**: 80 (štandardný HTTP)
- **Base URL**: `http://192.168.1.233`

## Mapovanie na prirodzený jazyk
- "štatistiky", "report", "top domény" → `kids_report`
- "štatistiky pre [zariadenie]" → semantic lookup → `kids_report_ip`
- "nastav limit [čas] pre [zariadenie]" → `kids_set_limit`
- "predvolený limit [čas]" → `kids_set_default_limit`
- "zablokuj [zariadenie]" → `kids_block` (vyžaduje potvrdenie!)
- "odblokuj [zariadenie]" → `kids_unblock`

## Bezpečnostné pravidlá
- Pri blokovaní/odblokovaní VŽDY vypýtaj potvrdenie
- Pri nastavení limitov upozorni ak je hodnota nezvyčajná (< 30 min alebo > 12 hodín)
- Pri zmenách vždy potvrď výsledok používateľovi
