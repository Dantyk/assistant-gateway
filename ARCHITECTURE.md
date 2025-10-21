# Finálna architektúra - Správne pochopenie

## Správna definícia pojmov

### Plugin
**Technológia / komunikačný adaptér**
- Obsahuje **komunikáciu na interfejsy**
- Príklady: `openhab`, `openwrt`, `notes`
- Nachádza sa v `src/plugins/`

### Inštancia
**Konkrétna konfigurácia pluginu**
- Má **priamu konfiguráciu** (tokeny, URL, SSH keys)
- Pridáva **špecifické veci** pre danú inštanciu:
  - Zoznam izieb
  - Zoznam smart zariadení v izbach
  - Zoznam blokovaných IP
  - Zoznam pravidiel
- Príklady: `oh_home`, `oh_cabin`, `kidsweb`, `standardweb`
- Nachádza sa v `instances/{plugin_type}/{instance_id}/`

### Doména
**Konverzačná téma spájajúca inštancie**
- Doména je **oblasť spájajúca inštancie do jednej témy**
- Jedna doména môže kombinovať **viacero inštancií** (aj rôznych pluginov)
- Príklady:
  - `my-smarthome` → kombinácia `oh_home` + `oh_cabin` (obe openhab)
  - `my-intranet` → kombinácia `kidsweb` + `standardweb` (obe openwrt)

## Architektúra projektu

```
Doména: my-smarthome (téma: chytré domácnosti)
  ├─ Inštancia: oh_home (plugin: openhab)
  │    └─ Konfigurácia: domov - zoznam izieb, zariadení, tokeny
  └─ Inštancia: oh_cabin (plugin: openhab)
       └─ Konfigurácia: chata - zoznam izieb, zariadení, tokeny

Doména: my-intranet (téma: internet/sieť)
  ├─ Inštancia: kidsweb (plugin: openwrt)
  │    └─ Konfigurácia: detský router - blokované IP, kvóty, SSH
  └─ Inštancia: standardweb (plugin: openwrt)
       └─ Konfigurácia: štandardný router - pravidlá, SSH

Systémové služby:
  └─ global_notes - dostupný pre všetky domény
```

## Príklad konverzácie

**User:** "aká je teplota v obývačke"
- **Domain Router** → `my-smarthome` (keyword: "teplota", "obývačka")
- **Instance Router** → `oh_home` (default, lebo nie je špecifikovaná chata)
- **Dispatcher** → zavolá `hab_get_item` na `oh_home` inštancii

**User:** "svetlo na chate"
- **Domain Router** → `my-smarthome` (keyword: "svetlo")
- **Instance Router** → `oh_cabin` (keyword: "chata")
- **Dispatcher** → zavolá `hab_get_item` na `oh_cabin` inštancii

**User:** "zablokuj YouTube pre deti"
- **Domain Router** → `my-intranet` (keyword: "deti", "zablokuj")
- **Instance Router** → `kidsweb` (keyword: "deti")
- **Dispatcher** → zavolá `net_block` na `kidsweb` inštancii

## Výhody tejto architektúry

1. **Logické zoskupenie** - jedna konverzačná téma môže pokrývať viacero lokácií/kontextov
2. **Flexibilita** - ľahko pridať novú inštanciu do existujúcej domény
3. **Čistá separácia**:
   - Plugin = JAK (technológia)
   - Inštancia = ČO (konkrétne zariadenia, miesta)
   - Doména = O ČOM (téma konverzácie)
4. **Škálovateľnosť** - jedna doména môže mať neobmedzený počet inštancií

## Súborová štruktúra

```
prompts/domains/
  my-smarthome.md       # Inštrukcie pre smart home doménu
  my-intranet.md        # Inštrukcie pre intranet doménu

instances/
  openhab/
    oh_home/            # Domov: config.yaml, lexicon.yaml, instructions.md
    oh_cabin/           # Chata: config.yaml, lexicon.yaml, instructions.md
  openwrt/
    kidsweb/            # Detský router: config.yaml, ssh.mjs
    standardweb/        # Štandardný router: config.yaml, ssh.mjs
  notes/
    global_notes/       # Globálne poznámky: notes.db

src/plugins/
  openhab-adapter.mjs   # OpenHAB REST API komunikácia
  openwrt-adapter.mjs   # OpenWrt SSH/API komunikácia
  notes-adapter.mjs     # SQLite notes databáza
```

## Konfigurácia

```yaml
domains:
  - name: "my-smarthome"
    plugins: ["oh_home", "oh_cabin"]    # 2 inštancie openhab pluginu

  - name: "my-intranet"
    plugins: ["kidsweb", "standardweb"] # 2 inštancie openwrt pluginu

plugins:
  - id: "oh_home"
    type: "openhab"                     # Plugin typ
    path: "./instances/openhab/oh_home"

  - id: "oh_cabin"
    type: "openhab"                     # Ten istý plugin, iná inštancia
    path: "./instances/openhab/oh_cabin"

  - id: "kidsweb"
    type: "openwrt"                     # Plugin typ
    path: "./instances/openwrt/kidsweb"

  - id: "standardweb"
    type: "openwrt"                     # Ten istý plugin, iná inštancia
    path: "./instances/openwrt/standardweb"
```

## Zhrnutie

✅ **Plugin** = technológia (openhab, openwrt, notes)
✅ **Inštancia** = konkrétna konfigurácia + špecifické dáta
✅ **Doména** = konverzačná téma kombinujúca inštancie
✅ **Jedna doména = viacero inštancií** (aj z rôznych pluginov)
✅ **my-smarthome** = oh_home + oh_cabin
✅ **my-intranet** = kidsweb + standardweb
