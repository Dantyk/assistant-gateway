# Embedding Models

Tento priečinok obsahuje lokálne stiahnuté embedding modely pre semantic search.

## Automatické sťahovanie

Modely sa automaticky sťahujú pri prvom použití podľa konfigurácie v `config/assistant.yaml`:

```yaml
semantic:
  enabled: true
  provider: "local"
  embedding_model: "Xenova/paraphrase-multilingual-MiniLM-L12-v2"
  models_dir: "./models"
```

## Podporované modely

- **Xenova/paraphrase-multilingual-MiniLM-L12-v2** (aktuálne používaný)
  - Multijazyčný model (50+ jazykov vrátane slovenčiny)
  - ONNX formát (kompatibilný s transformers.js)
  - Veľkosť: ~113 MB
  
- **Xenova/all-MiniLM-L6-v2**
  - Menší model, optimalizovaný pre angličtinu
  - ONNX formát
  - Veľkosť: ~23 MB

## Poznámky

- Modely sú v `.gitignore` (ignorované Gitom kvôli veľkosti)
- Pri prvom spustení sa model stiahne z HuggingFace Hub
- Cache sa ukladá do `models/<model-name>/`
- Transformers.js vyžaduje ONNX formát
