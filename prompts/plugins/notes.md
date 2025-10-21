# Notes Adapter - Plugin Documentation

## Popis

Notes adapter poskytuje perzistentnú pamäť pre AI asistenta pomocou SQLite databázy s podporou vektorového vyhľadávania (embeddings).

## Operácie

### GET operácie

#### `note_get`
**Účel:** Získa hodnotu konkrétnej poznámky podľa kľúča.

**Parametre:**
- `key` (string, required) - Kľúč poznámky

**Príklad:**
```javascript
call_tool(plugin="notes", instance="global_notes", op="note_get",
          args={"key": "my-intranet:preferred_instance"})
```

**Response:**
```json
{
  "ok": true,
  "key": "my-intranet:preferred_instance",
  "value": "kidsweb",
  "tags": null,
  "created_at": 1234567890,
  "updated_at": 1234567890
}
```

---

#### `notes_list`
**Účel:** Vypíše všetky poznámky v databáze.

**Parametre:** (žiadne)

**Príklad:**
```javascript
call_tool(plugin="notes", instance="global_notes", op="notes_list", args={})
```

**Response:**
```json
{
  "ok": true,
  "notes": [
    {
      "key": "my-intranet:device_007n7",
      "value": "Davidov mobil",
      "tags": "device,david",
      "created_at": 1234567890,
      "updated_at": 1234567890
    },
    ...
  ]
}
```

---

#### `notes_search`
**Účel:** Vyhľadáva poznámky podľa **prefixu kľúča** alebo **fulltextovo v hodnotách**.

**Parametre:**
- `prefix` (string, optional) - Prefix kľúča (napr. "my-intranet:device_")
- `query` (string, optional) - Fulltext query v hodnotách

**Príklad - prefix search:**
```javascript
call_tool(plugin="notes", instance="global_notes", op="notes_search",
          args={"prefix": "my-intranet:device_"})
```

**Príklad - fulltext search:**
```javascript
call_tool(plugin="notes", instance="global_notes", op="notes_search",
          args={"query": "David"})
```

**Response:**
```json
{
  "ok": true,
  "notes": [
    {
      "key": "my-intranet:device_007n7",
      "value": "Davidov mobil",
      "tags": "device,david"
    }
  ]
}
```

---

#### `notes_semantic_search`
**Účel:** Sémantické vyhľadávanie poznámok pomocou vektorových embeddings (cosine similarity).

**Parametre:**
- `query` (string, required) - Natural language query
- `limit` (number, optional, default=5) - Počet výsledkov

**Príklad:**
```javascript
call_tool(plugin="notes", instance="global_notes", op="notes_semantic_search",
          args={"query": "zariadenia patriace Davidovi", "limit": 10})
```

**Response:**
```json
{
  "ok": true,
  "results": [
    {
      "key": "my-intranet:device_007n7",
      "value": "Davidov mobil",
      "tags": "device,david",
      "score": 0.87
    }
  ]
}
```

**Poznámka:** Vyžaduje `vector_search.enabled: true` v config.yaml.

---

#### `semantic_map`
**Účel:** Mapuje natural language query na item z lexikonu (napr. "obývačka" → "Living_Temp").

**Parametre:**
- `query` (string, required) - Natural language query
- `topK` (number, optional, default=5) - Počet výsledkov

**Príklad:**
```javascript
call_tool(plugin="notes", instance="global_notes", op="semantic_map",
          args={"query": "obývačka", "topK": 3})
```

**Response:**
```json
{
  "ok": true,
  "results": [
    {"item": "Living_Temp", "score": 1.0},
    {"item": "Living_Light", "score": 0.8}
  ]
}
```

---

### SET operácie

#### `note_set`
**Účel:** Uloží alebo aktualizuje poznámku.

**Parametre:**
- `key` (string, required) - Kľúč poznámky (formát: `domain:category_identifier`)
- `value` (string, required) - Hodnota poznámky
- `tags` (string, optional) - Čiarkami oddelené tagy pre kategorizáciu

**Príklad:**
```javascript
call_tool(plugin="notes", instance="global_notes", op="note_set",
          args={
            "key": "my-intranet:device_007n7",
            "value": "Davidov mobil",
            "tags": "device,david,mobile"
          })
```

**Response:**
```json
{
  "ok": true,
  "message": "Note saved: my-intranet:device_007n7",
  "embedding_generated": true
}
```

**Automatické správanie:**
- Generuje embedding pre vector search (ak je povolený)
- Extrahuje kategóriu z tagov pre semantic search
- Ukladá timestamp (created_at, updated_at)

---

#### `note_delete`
**Účel:** Vymaže poznámku.

**Parametre:**
- `key` (string, required) - Kľúč poznámky na vymazanie

**Príklad:**
```javascript
call_tool(plugin="notes", instance="global_notes", op="note_delete",
          args={"key": "my-intranet:device_007n7"})
```

**Response:**
```json
{
  "ok": true,
  "message": "Note deleted: my-intranet:device_007n7"
}
```

**Automatické správanie:**
- Vymaže embedding z vectors.db
- Vymaže záznam z notes.db

---

#### `notes_reindex_vectors`
**Účel:** Pregeneruje všetky embeddings pre existujúce poznámky.

**Parametre:** (žiadne)

**Príklad:**
```javascript
call_tool(plugin="notes", instance="global_notes", op="notes_reindex_vectors", args={})
```

**Response:**
```json
{
  "ok": true,
  "message": "Reindexed 15 notes",
  "stats": {
    "total_notes": 15,
    "reindexed": 15,
    "errors": 0
  }
}
```

**Použitie:**
- Po upgrade embedding modelu
- Po migrácii databázy
- Pri problémoch so semantic search

---

## Konfigurácia

### Instance Config (`instances/notes/global_notes/config.yaml`)

```yaml
driver: sqlite
instructions_file: "./global_notes.md"
connection:
  dsn: "file:./notes.db?mode=rwc"
  pragmas: { journal_mode: "WAL" }

semantic:
  provider: "openai"                     # "openai" alebo "local"
  embedding_model: "text-embedding-3-small"
  index_path: "./semantic.index.sqlite"
  models_dir: "./models"
  
  vector_search:
    enabled: true                        # Povoliť vector search
    dimension: 1536                      # Embedding dimension (text-embedding-3-small)
    min_score: 0.5                       # Minimálna cosine similarity

lexicon:
  file: "./lexicon.yaml"                 # Pre semantic_map operáciu
  provider: "simple"                     # "simple" alebo "openai"

ops:
  get:
    note_get: { args: { key: "string" } }
    notes_list: { args: {} }
    notes_search: { args: { prefix: "string?", query: "string?" } }
    notes_semantic_search: { args: { query: "string", limit: "number?" } }
    semantic_map: { args: { query: "string", topK: "number?" } }
  set:
    note_set: { args: { key: "string", value: "string", tags: "string?" } }
    note_delete: { args: { key: "string" } }
    notes_reindex_vectors: { args: {} }
```

---

## Key Naming Convention

**Formát:** `domain:category_identifier`

**Príklady:**
- `my-intranet:preferred_instance` - Persistent preference
- `my-intranet:device_007n7` - Informácie o zariadení
- `my-smarthome:lights.livingroom.brightness` - Smart home state
- `profile.user123.last_domain` - User preference

**Benefity:**
- Jednoduchá filtrácia cez `notes_search(prefix="my-intranet:")`
- Jasná kategorizácia poznámok
- Podpora multi-domain setup

---

## Databázová schéma

### `notes.db`
```sql
CREATE TABLE notes (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  tags TEXT,
  created_at INTEGER DEFAULT (strftime('%s','now')),
  updated_at INTEGER DEFAULT (strftime('%s','now'))
);

CREATE INDEX idx_notes_tags ON notes(tags);
CREATE INDEX idx_notes_updated ON notes(updated_at DESC);
```

### `vectors.db`
```sql
CREATE TABLE embeddings (
  key TEXT PRIMARY KEY,
  embedding BLOB NOT NULL,
  created_at INTEGER DEFAULT (strftime('%s','now'))
);
```

---

## Vector Search Flow

1. **note_set** → generuje embedding → uloží do vectors.db
2. **notes_semantic_search** → generuje query embedding → cosine similarity
3. **note_delete** → vymaže embedding z vectors.db
4. **notes_reindex_vectors** → bulk regeneration všetkých embeddingov

---

## Best Practices

### ✅ SPRÁVNE

```javascript
// Prefix search pre device listing
notes_search(prefix="my-intranet:device_")

// Semantic search pre natural language
notes_semantic_search(query="zariadenia patriace Davidovi")

// Fulltext search v hodnotách
notes_search(query="mobil")
```

### ❌ NESPRÁVNE

```javascript
// DON'T: Semantic search bez query
notes_semantic_search(args={})

// DON'T: note_get bez key
note_get(args={})

// DON'T: notes_search bez prefix ani query
notes_search(args={})
```

---

## Debugging

```javascript
// Check vector stats
const stats = await getVectorStats('./vectors.db');
console.log(stats); // { count: 15, avgDimension: 1536 }

// Reindex if semantic search fails
notes_reindex_vectors()
```

---

## Dependencies

- `better-sqlite3` - SQLite database
- `@xenova/transformers` - Local embeddings (optional)
- OpenAI API - Cloud embeddings (optional)

---

## Related Files

- **Adapter:** `src/plugins/notes/notes-adapter.mjs`
- **Vector Store:** `src/core/vector/vector-store.mjs`
- **Embedding Service:** `src/core/embedding/embedding-service.mjs`
- **Instance Config:** `instances/notes/global_notes/config.yaml`
- **Instance Instructions:** `instances/notes/global_notes/global_notes.md`
