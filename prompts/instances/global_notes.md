# Globálne inštrukcie - Správa poznámok (Notes)

## Popis

Poznámky (`global_notes`) sú **centralizovaná znalostná báza** dostupná pre **všetky domény**.
- **Plugin**: `notes`
- **Inštancia**: `global_notes`
- **Použitie**: Persistent pamäť, mapovanie názvov na ID, ukladanie preferencií

## Volanie notes operácií

**KRITICKÉ**: VŽDY používaj `plugin="notes"` a `instance="global_notes"`
```javascript
call_tool(plugin="notes", instance="global_notes", op="...", args={...})
```

❌ **NESPRÁVNE**: `plugin="my-intranet"`, `instance="my-intranet"`
✅ **SPRÁVNE**: `plugin="notes"`, `instance="global_notes"`

## Operácie

### 1. note_set - Uloženie poznámky
**Použitie**: Uložiť novú poznámku alebo aktualizovať existujúcu

```javascript
call_tool(plugin="notes", instance="global_notes", op="note_set",
          args={
            "key": "domain:category_identifier",  // Structured key
            "value": "Ľubovoľný text alebo JSON"
          })
```

**Príklady kľúčov:**
- `my-intranet:preferred_instance` - Posledná použitá inštancia
- `my-intranet:device_007n7` - Info o zariadení
- `my-smarthome:room_livingroom` - Mapovanie názvu na Item ID
- `user:preference_language` - Používateľská preferencia

### 2. note_get - Získanie poznámky
**Použitie**: Získať poznámku podľa presného kľúča

```javascript
call_tool(plugin="notes", instance="global_notes", op="note_get",
          args={"key": "my-intranet:preferred_instance"})
```

**DÔLEŽITÉ**: Vyžaduje **presný kľúč**. Ak kľúč nepoznáš, použi `notes_search` alebo `notes_list`.

### 3. notes_list - Zoznam všetkých poznámok
**Použitie**: Vypísať VŠETKY poznámky v databáze

```javascript
call_tool(plugin="notes", instance="global_notes", op="notes_list", args={})
```

**Kedy použiť:**
- Používateľ chce "vypísať všetky poznámky"
- Pred vymazaním všetkých poznámok (ukáž zoznam)
- Debug - zistiť čo je v databáze

### 4. notes_search - Vyhľadávanie podľa prefixu kľúča
**Použitie**: Nájsť poznámky s kľúčmi začínajúcimi na prefix

```javascript
call_tool(plugin="notes", instance="global_notes", op="notes_search",
          args={"prefix": "my-intranet:device_"})
```

**Príklady:**
- `prefix="my-intranet:device_"` → Všetky zariadenia v my-intranet
- `prefix="my-smarthome:room_"` → Všetky miestnosti v smart home
- `prefix="user:"` → Všetky používateľské preferencie

**KRITICKÉ**: Pre structured kľúče (napr. zariadenia) VŽDY použi `notes_search`, NIE `notes_semantic_search`!

### 5. notes_semantic_search - Sémantické vyhľadávanie
**Použitie**: Vyhľadať poznámky podľa prirodzeného jazyka (využíva embeddings)

```javascript
call_tool(plugin="notes", instance="global_notes", op="notes_semantic_search",
          args={"query": "Davidove zariadenia"})
```

**Kedy použiť:**
- Používateľ sa pýta prirodzeným jazykom
- Neexistuje jasný structured prefix
- Hľadáš podobný obsah (nie presný match)

**Obmedzenia:**
- Vyžaduje vector embeddings (môže byť pomalšie)
- Menej presné pre structured data

### 6. note_delete - Vymazanie poznámky
**Použitie**: Vymazať poznámku podľa kľúča

```javascript
call_tool(plugin="notes", instance="global_notes", op="note_delete",
          args={"key": "my-intranet:device_007n7"})
```

**KRITICKÉ PRAVIDLÁ:**
- VŽDY zavolaj `note_delete` pri vymazaní - NEZABUDNI!
- NIKDY nepovedz "vymažem" bez skutočného volania
- Pri mazaní všetkých poznámok najprv `notes_list`, potom `note_delete` pre každý kľúč

### 7. notes_reindex_vectors - Reindexovanie embeddings
**Použitie**: Regenerovať vector embeddings pre všetky poznámky

```javascript
call_tool(plugin="notes", instance="global_notes", op="notes_reindex_vectors", args={})
```

**Kedy použiť:**
- Semantic search nefunguje správne
- Po zmene embedding modelu
- Ručne len na požiadanie používateľa

## Workflow - Správa poznámok

### Ukladanie informácií
```
Používateľ: "Zapamataj si, že Davidov mobil je 007n7"

AI:
  1. call_tool(plugin="notes", instance="global_notes", op="note_set",
               args={"key": "my-intranet:device_007n7", "value": "Davidov mobil"})
  2. Potvrdenie: "Uložil som: Davidov mobil má identifier 007n7"
```

### Vyhľadávanie zariadení
```
Používateľ: "Ktoré zariadenia patria Davidovi?"

AI:
  1. call_tool(plugin="notes", instance="global_notes", op="notes_search",
               args={"prefix": "my-intranet:device_"})
  2. Filtruj výsledky obsahujúce "David" v value
  3. Zobraz: "Davidove zariadenia: 007n7 (Davidov mobil), ..."
```

### Persistent preference (doména my-intranet)
```
Používateľ: "detsky internet - system_info"

AI:
  1. call_tool(plugin="notes", instance="global_notes", op="note_set",
               args={"key": "my-intranet:preferred_instance", "value": "kidsweb"})
  2. Vykonaj system_info na kidsweb
  3. Potvrdenie: "Použijem detský internet. Systém: ..."
```

### Vymazanie poznámok
```
Používateľ: "Vymaž všetky poznámky"

AI:
  1. call_tool(plugin="notes", instance="global_notes", op="notes_list")
  2. Ukáž zoznam s počtom
  3. Opýtaj sa: "Naozaj chceš vymazať X poznámok? Potvrď prosím."
  4. Po potvrdení: pre každý kľúč zavolaj note_delete(key="...")
  5. Potvrdenie: "Vymazal som X poznámok: [zoznam kľúčov]"
```

## Pravidlá používania

### ✅ SPRÁVNE
- Structured kľúče: `domain:category_identifier`
- Používať `notes_search` pre structured data
- Volať `note_delete` pri každom vymazaní
- Ukladať preferencie pre persistent správanie

### ❌ NESPRÁVNE
- `note_get` bez presného kľúča
- `notes_semantic_search` pre structured kľúče (zariadenia, miestnosti)
- Povedať "vymažem" bez volania `note_delete`
- Používať nesprávny plugin/instance (nie `global_notes`)

## Konvencie názvov kľúčov

**Formát**: `domain:category_identifier`

**Príklady:**
- `my-intranet:preferred_instance` - Preferovaná inštancia
- `my-intranet:device_<hostname>` - Info o zariadení
- `my-smarthome:room_<name>` - Mapovanie názvu na Item ID
- `my-smarthome:preferred_instance` - Preferovaná inštancia
- `user:language` - Jazyk používateľa
- `user:timezone` - Časová zóna

**Výhody:**
- Ľahké filtrovanie podľa prefixu
- Jednoznačná príslušnosť k doméne
- Konzistentná štruktúra
