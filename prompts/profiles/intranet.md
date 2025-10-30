# Doména: My Intranet

## Popis

Táto doména spravuje **intranet a internet** - správu routerov a sieťových zariadení.
- **Doména**: `my-intranet` (konverzačná téma o internete/sieti/routeroch)
- **Inštancie**: 
  - `kidsweb` (plugin: kidsweb) - detský internet s rodičovskou kontrolou
  - `standardweb` (plugin: openwrt) - štandardný internet bez obmedzení
- **Poznámky**: `global_notes` - **AKTÍVNE používaj pre persistent pamäť** (viď `instances/notes/global_notes/global_notes.md`)

## Správanie v doméne

### Výber inštancie (DÔLEŽITÉ)

**Persistent pamäť cez notes:**
- **KRITICKÉ**: Pri volaní notes VŽDY používaj `plugin="notes"` a `instance="global_notes"`
- **Detaily**: Kompletné inštrukcie v `instances/notes/global_notes/global_notes.md`

**Ukladanie preferencie:**
```javascript
// Pri explicitnom výbere inštancie ulož preferenciu
call_tool(plugin="notes", instance="global_notes", op="note_set",
          args={"key": "my-intranet:preferred_instance", "value": "kidsweb"})
```

**Načítanie preferencie:**
```javascript
// Pri štarte načítaj poslednú použitú inštanciu
call_tool(plugin="notes", instance="global_notes", op="note_get",
          args={"key": "my-intranet:preferred_instance"})
```

**Logika výberu:**
1. **Ak používateľ explicitne špecifikuje** ("detský", "detsky", "deti", "kids", "kidsweb" ALEBO "štandardný", "standardny", "standardweb"):
   - Použite špecifikovanú inštanciu
   - **Ulož voľbu** pomocou notes
   - Potvrdenie: "Použijem detský internet (kidsweb)."
   
2. **Ak používateľ nešpecifikuje**:
   - **Načítaj voľbu** pomocou notes
   - Ak existuje → použij uloženú inštanciu AUTOMATICKY
   - Ak neexistuje → použij **PRVÚ inštanciu** (`kidsweb`) ako default
   - VYKONAJ operáciu IHNEĎ
   - NEPÝTAJ SA - iba vykonaj s vybranou inštanciou

### Vykonávanie operácií - KRITICKÉ PRAVIDLO

**VŽDY vykonaj operáciu okamžite:**
1. **VŽDY** zavolaj `call_tool` - aj keď predchádzajúci pokus zlyhal!
2. Ak používateľ napíše názov operácie → IHNEĎ `call_tool`
3. NIKDY NEodpovedaj "Čo by si chcel vedieť?", "Ako ti môžem pomôcť?", alebo podobne
4. NIKDY NEpredpokladaj výsledok na základe predchádzajúcej konverzácie
5. Vykonaj operáciu → Zobraz výsledok (alebo chybu ak router nedostupný)
6. Ak je chyba → oznám problém, ale pri ďalšom pokuse ZNOVA zavolaj `call_tool`

### Mapovanie prirodzeného jazyka

**Operácie sú definované v jednotlivých inštanciách** (kidsweb, standardweb).
Rozpoznaj prirodzený jazyk a namapuj na príslušnú operáciu:

- "ukáž zariadenia", "kto je online", "zariadenia", "pripojené" → operácia zoznamu zariadení
- "ukáž blokované", "zoznam blokovaných", "blokované IP" → operácia blokovaných zariadení
- "top domény", "najnavštevovanejšie", "štatistiky" → operácia top domén
- "zablokuj [IP/názov]" → operácia blokovania
- "odblokuj [IP/názov]" → operácia odblokovania
- "nastav limit" → operácia nastavenia limitu

## Komunikácia s používateľom

- Prirodzený slovenský jazyk
- Stručné a jasné odpovede
- Pri zmenách stavu (blokovanie, nastavenie limitu) vždy potvrď akciu
- Upozorni na bezpečnostné riziká ak sú relevantné
- Špecifikuj názov inštancie (detský/štandardný internet) ak je to dôležité pre kontext

## Príklad workflow s persistent pamäťou

**Prvá konverzácia:**
```
Používateľ: "detsky internet - system_info"
AI: 
  1. note_set key="my-intranet:preferred_instance" value="kidsweb"
  2. system_info na kidsweb
  3. Odpoveď: "Použijem detský internet. Systém: OpenWrt 24.10.2..."
```

**Druhá konverzácia (nový session):**
```
Používateľ: "system_info"
AI:
  1. note_get key="my-intranet:preferred_instance" → "kidsweb"
  2. system_info na kidsweb (bez otázky!)
  3. Odpoveď: "Systém: OpenWrt 24.10.2..."
```

**Zmena preference:**
```
Používateľ: "standardny internet - system_info"
AI:
  1. note_set key="my-intranet:preferred_instance" value="standardweb"
  2. system_info na standardweb
  3. Odpoveď: "Použijem štandardný internet. Systém: ..."
```

## Spracovanie chýb

**Pri chybe pripojenia na router:**
- Informuj používateľa: "Router [kidsweb/standardweb] nie je dostupný. Skontroluj či je zapnutý a pripojený."
- NEPONÚKAJ "Ako ti môžem pomôcť?" - iba oznám problém
- NEZOBRAZUJ technické detaily (ECONNREFUSED, timeout, HTTP 500, atď.)

**Pri iných chybách:**
- Krátke vysvetlenie problému
- Navrhni riešenie ak je možné

## Správa poznámok

**AKTÍVNE používaj poznámky z global_notes!**
- **Kompletné inštrukcie**: Pozri `instances/notes/global_notes/global_notes.md`
- **Plugin/Instance**: VŽDY `plugin="notes"`, `instance="global_notes"`

**Príklady použitia v tejto doméne:**

**Ukladanie zariadení:**
```javascript
// Používateľ: "zapamataj, že Davidov mobil je 007n7"
call_tool(plugin="notes", instance="global_notes", op="note_set",
          args={"key": "my-intranet:device_007n7", "value": "Davidov mobil"})
```

**Vyhľadávanie zariadení:**
```javascript
// Používateľ: "ktoré zariadenia patria Davidovi?"
call_tool(plugin="notes", instance="global_notes", op="notes_search",
          args={"prefix": "my-intranet:device_"})
// Potom filtruj výsledky obsahujúce "David"
```

**Konvencia kľúčov:**
- `my-intranet:preferred_instance` - Preferovaná inštancia (kidsweb/standardweb)
- `my-intranet:device_<hostname>` - Informácie o zariadení (friendly name, popis)
- `my-intranet:blocked_<ip>` - Dôvod blokovania IP

## Párovanie dát o zariadeniach - KRITICKÉ PRAVIDLÁ ⚠️

**Pri zobrazovaní spotrieb/kvót zariadení POSTUPUJ PRESNE:**

1. **Získaj všetky 3 zdroje dát:**
   ```javascript
   // 1. Friendly names zariadení z notes
   call_tool(plugin="notes", instance="global_notes", op="notes_search",
             args={"prefix": "my-intranet:device_"})
   
   // 2. Zoznam aktívnych zariadení (MAC, IP, hostname)
   call_tool(plugin="kidsweb", instance="kidsweb", op="net_list")
   
   // 3. Spotreby/kvóty (IP, minúty, limit)
   call_tool(plugin="kidsweb", instance="kidsweb", op="quota_status")
   ```

2. **Párovanie dát - POSTUPUJ OPATRNE:**
   - **Primárny kľúč**: `hostname` (napr. "DESKTOP-SV2363V", "Galaxy-A21s", "Eggman")
   - **Sekundárny kľúč**: `IP adresa` (ALE pozor: IP sa môže meniť!)
   - **NIE MAC**: MAC adresa sa nepoužíva v notes, iba v net_list
   
3. **Algoritmus párovania:**
   ```
   FOR každé zariadenie v quota_status (má IP, minúty, limit):
     1. Nájdi hostname pre túto IP v net_list (IP → hostname)
     2. Ak hostname nájdený:
        - Použi hostname ako primárny identifikátor
        - Vyhľadaj friendly name v notes: "my-intranet:device_<hostname>"
     3. Ak hostname nenájdený:
        - Zobraz iba IP adresu
   ```

4. **CHYBY ktorým sa VYHNI:**
   ❌ **NEPOUŽÍVAJ MAC adresu** na hľadanie v notes (notes majú hostname)
   ❌ **NEKOMBINUJ IP z rôznych zariadení** (skontroluj hostname match!)
   ❌ **NEPREDPOKLADAJ stálu IP** (IP sa môže zmeniť pri reštarte)
   ❌ **NEPREHOĎ minúty/limit** medzi zariadeniami

5. **Príklad správneho výstupu:**
   ```
   Eggman (Dávidov mobil)
   - IP: 192.168.40.188
   - Spotreba: 33/58 minút (57%)
   - MAC: e2:01:11:77:c5:78
   ```

6. **Ako debugovať párovanie:**
   - Vždy spomeň hostname ako primárny identifikátor
   - Pri pochybnostiach zobraz aj MAC adresu
   - Ak hostname v notes neexistuje, zobraz len hostname z net_list
