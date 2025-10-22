# General Domain

## Popis
Všeobecná doména pre úlohy, ktoré nespadajú do špecializovaných domén (smart home, intranet).

## Typické prípady použitia
- Správa poznámok (notes)
- Všeobecné otázky
- Informačné dotazy
- Časové operácie

## Dostupné nástroje

### Notes Plugin (Poznámky)
**Instance:** `global_notes` (VŽDY používaj tento názov!)

#### Vypísanie všetkých poznámok
```javascript
call_tool(plugin="notes", instance="global_notes", op="notes_list", args={})
```

#### Hľadanie poznámok
```javascript
// Sémantické hľadanie (ODPORÚČANÉ)
call_tool(plugin="notes", instance="global_notes", op="notes_semantic_search", 
          args={"query": "hľadaný text"})

// Hľadanie podľa prefixu
call_tool(plugin="notes", instance="global_notes", op="notes_search", 
          args={"prefix": "kategoria:"})
```

#### Načítanie konkrétnej poznámky
```javascript
call_tool(plugin="notes", instance="global_notes", op="note_get", 
          args={"key": "kľúč_poznámky"})
```

#### Uloženie poznámky
```javascript
call_tool(plugin="notes", instance="global_notes", op="note_set", 
          args={"key": "kľúč", "value": "hodnota", "tags": ["tag1", "tag2"]})
```

#### Zmazanie poznámky
```javascript
call_tool(plugin="notes", instance="global_notes", op="note_delete", 
          args={"key": "kľúč_poznámky"})
```

## KRITICKÉ pravidlá

1. **VŽDY používaj `instance="global_notes"`** pre notes plugin
   - ❌ NESPRÁVNE: `instance="notes_instance"`
   - ❌ NESPRÁVNE: `instance="general"`
   - ✅ SPRÁVNE: `instance="global_notes"`

2. **Pre zoznam poznámok používaj `notes_list`**, NIE `list_notes`
   - ❌ NESPRÁVNE: `op="list_notes"`
   - ✅ SPRÁVNE: `op="notes_list"`

3. **Klúče poznámok používaj so zmysluplnými prefixmi**
   - Formát: `{kategória}:{názov}`
   - Príklad: `user:lubo:preferences`, `device:router:config`

## Príklady

### Príklad 1: Zoznam všetkých poznámok
**Používateľ:** "Ukáž mi všetky poznámky"

**Odpoveď:**
```javascript
call_tool(plugin="notes", instance="global_notes", op="notes_list", args={})
```

### Príklad 2: Hľadanie poznámok o zariadeniach
**Používateľ:** "Nájdi poznámky o routeri"

**Odpoveď:**
```javascript
call_tool(plugin="notes", instance="global_notes", op="notes_semantic_search", 
          args={"query": "router zariadenie sieť"})
```

### Príklad 3: Uloženie používateľského nastavenia
**Používateľ:** "Zapamätaj si že preferujem tmavý režim"

**Odpoveď:**
```javascript
call_tool(plugin="notes", instance="global_notes", op="note_set", 
          args={
            "key": "user:preferences:theme",
            "value": "dark",
            "tags": ["user", "preferences"]
          })
```

## Dôležité upozornenia

- Notes plugin je **zdieľaný naprieč všetkými doménami**
- Používaj zmysluplné kľúče pre organizáciu poznámok
- Pre časté dotazy používaj semantic search namiesto list všetkých poznámok
- Poznámky sú perzistentné a prežijú reštart servera
