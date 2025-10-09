# Embedding Configuration Examples

The assistant-gateway now supports both OpenAI and local embedding models for semantic recognition.

## OpenAI Configuration (existing)

```yaml
semantic:
  enabled: true
  provider: "openai"
  embedding_model: "text-embedding-3-small"
  threshold: 0.62
```

## Local Model Configuration (new)

```yaml
semantic:
  enabled: true
  provider: "local"
  embedding_model: "all-MiniLM-L6-v2"  # HuggingFace model name
  models_dir: "./models"                # Where to download/cache models
  threshold: 0.62
```

## Supported Local Models

Popular sentence transformer models that can be downloaded automatically:

- `all-MiniLM-L6-v2` - Fast, good balance of speed and quality (384 dimensions)
- `all-mpnet-base-v2` - Higher quality, slower (768 dimensions)  
- `paraphrase-multilingual-MiniLM-L12-v2` - Multilingual support
- `distiluse-base-multilingual-cased` - Multilingual, faster

## Configuration Updates

Update your configuration files to include the embedding provider:

### Main configuration (assistant.config.yaml)

```yaml
domains_router:
  semantic:
    enabled: true
    provider: "local"                    # or "openai"
    embedding_model: "all-MiniLM-L6-v2" # or "text-embedding-3-small" for OpenAI
    threshold: 0.62
    candidates: [...]

domains:
  - name: "smarthome"
    router:
      semantic:
        enabled: true
        provider: "local"                    # or "openai"
        embedding_model: "all-MiniLM-L6-v2" # or "text-embedding-3-small" for OpenAI
        threshold: 0.65
        candidates: [...]
```

### Instance configuration (instances/openhab/oh_home/config.yaml)

```yaml
semantic:
  provider: "local"                    # or "openai" 
  embedding_model: "all-MiniLM-L6-v2" # or "text-embedding-3-small" for OpenAI
  index_path: "./semantic.index.sqlite"
  models_dir: "./models"               # Only needed for local models
```

### Notes instance configuration (instances/notes/global_notes/config.yaml)

```yaml
semantic:
  provider: "local"
  embedding_model: "all-MiniLM-L6-v2"
  index_path: "./semantic.index.sqlite"
  models_dir: "./models"             # automatically resolved to project root

lexicon:
  file: "./lexicon.yaml"

ops:
  get:
    semantic_map: {}                 # semantic search operation
```

## Model Download

Local models are automatically downloaded on first use and cached in the `models_dir`. 
No manual setup required - just configure the provider and model name.

## Fallback Behavior

If embedding generation fails for any reason, the system will automatically fall back to simple string matching to ensure continued functionality.