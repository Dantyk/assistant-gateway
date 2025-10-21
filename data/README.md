# Data Directory

**ℹ️ This directory contains runtime data and logs (NOT committed to git).**

## Structure

```
data/
├── instances/
│   ├── notes.db         # SQLite notes database
│   └── vectors.db       # Vector embeddings database
└── server.log           # Server runtime log
```

## Files

- **notes.db** - Global notes database (managed by notes adapter)
- **vectors.db** - Vector embeddings for semantic search
- **server.log** - Server output (redirected via nohup)

## Management

- ✅ Auto-created by adapters on first run
- ✅ Backed up regularly (outside git)
- ❌ Not committed to git (listed in `.gitignore`)
