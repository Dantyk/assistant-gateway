# Inštancia: standardweb (štandardný internet)

## Popis
OpenWrt router pre štandardný internet bez rodičovskej kontroly.

**Používa generický OpenWrt adapter** - všetky operácie sú definované v `openwrt-adapter.md`.

## Dostupné operácie

Táto inštancia používa **štandardné SSH operácie** z generického OpenWrt adaptera:
- `net_list` - Zoznam pripojených zariadení
- `net_blocked` - Zoznam blokovaných IP
- `net_block` / `net_unblock` - Blokovanie/odblokovanie (vyžaduje potvrdenie!)
- `web_status` - Stav web monitoringu
- `web_top` - Top domény
- `semantic_map` - Vyhľadávanie zariadení

📖 **Detail operácií**: Pozri `src/plugins/openwrt-adapter.md`

## SSH pripojenie
- **Host**: z konfigurácie `${OPENWRT_HOST}`
- **User**: root
- **Auth**: SSH kľúč (`./ssh_key`)

## Poznámky
- Žiadne špecifické rozšírenia
- Žiadne obmedzenia/zakázané operácie
- Štandardné bezpečnostné pravidlá z generického adaptera
