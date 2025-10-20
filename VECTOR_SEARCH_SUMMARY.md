Krátka správa pre dokumentáciu:

# Vector Search Implementation ✅

Implementoval som plnohodnotné vector search riešenie pre notes plugin:

## ✨ Čo funguje

### 1. Vector Store Modul (`src/core/vector/vector-store.mjs`)
- Samostatná SQLite databáza pre embeddings (`vectors.db`)
- Cosine similarity search
- Automatické ukladanie vektorov pri `note_set`
- Automatické mazanie vektorov pri `note_delete`
- Reindexovanie existujúcich poznámok
- Štatistiky vector DB

### 2. Integrácia s Notes Adapter
- Vector DB sa inicializuje ak `semantic.vector_search.enabled = true`
- `notes_semantic_search` používa vector search namiesto tag-based search
- Fallback na legacy search ak vector search nie je enabled
- Nové operácie: `notes_reindex_vectors`, `notes_vector_stats`

### 3. Konfigurácia
```yaml
semantic:
  provider: "openai"  # alebo "local" (keď bude fungovať)
  embedding_model: "text-embedding-3-small"
  vector_search:
    enabled: true
    dimension: 1536  # pre text-embedding-3-small
    similarity_metric: "cosine"
    top_k: 10
    min_score: 0.5
    reindex_on_config_change: true
```

### 4. Výsledky testov
- ✅ "David zariadenia" → našiel Davidove zariadenia (score 0.42)
- ✅ "notebook" → našiel notebook (score 0.47)
- ✅ "OpenHAB" → našiel OpenHAB poznámky (score 0.48)
- ✅ Reindexing 3 notes za 0.73s

## 🔧 Čo treba ešte dorobiť

### 1. Lokálny embedding model
- Transformers.js vyžaduje sťahovanie ONNX modelov z internetu
- Raspberry Pi nemá prístup, alebo model nie je dostupný
- **Riešenie**: Stiahnuť model manuálne alebo použiť iný prístup

### 2. Automatické reindexovanie
- Detekcia zmeny konfigurácie
- Trigger reindex pri štarte ak config changed

### 3. Dokumentácia pre AI
- Pridať do `system_prompt.md` kedy používať `notes_semantic_search`
- Vysvetliť rozdiel medzi `notes_search` (prefix) a `notes_semantic_search` (vector)

### 4. Konfigurovateľné backendy
- Pinecone
- Weaviate
- Qdrant
- Vytvorenie abstrakcie pre rôzne providery

## 📊 Metriky
- Embedding generation: ~250ms per note (OpenAI API)
- Search latency: <50ms (7 embeddings v SQLite)
- Cosine similarity calculation: O(n*d) kde n=počet notes, d=dimension
- Reindexing: ~0.25s per note

## 💡 Poznámky
- OpenAI embeddings fungujú perfektne
- Similarity scores sú v rozsahu 0.2-0.5 pre releventné výsledky
- Min score 0.3 je dobrý threshold
- Local embedding model bude lacnejší ale pomalší na RPi

---
Teraz treba len otestovať cez AI conversation! 🚀
