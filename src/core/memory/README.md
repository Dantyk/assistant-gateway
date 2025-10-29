# Memory System

## Overview

Per-profile conversational memory system with LLM-based summarization, enabling the assistant to maintain context across sessions.

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│                      Server (server.mjs)                │
│  ┌──────────────────────────────────────────────────┐   │
│  │  1. Load Memory Fragment (before LLM)            │   │
│  │     → buildProfileMemoryFragment()               │   │
│  │       - Fetch summary                            │   │
│  │       - Fetch recent events                      │   │
│  │       - Semantic search (user input)             │   │
│  │       - Rank by: 0.6×semantic + 0.4×recency      │   │
│  │       - Return markdown fragment                 │   │
│  │                                                   │   │
│  │  2. Inject into System Prompt                    │   │
│  │     messages = [                                 │   │
│  │       {role: 'system', content: base + memory}   │   │
│  │       {role: 'user', content: userInput}         │   │
│  │     ]                                            │   │
│  │                                                   │   │
│  │  3. Save Event (after LLM)                       │   │
│  │     → appendEvent({actor, profileId, text})      │   │
│  │       - PII redaction (optional)                 │   │
│  │       - SHA256 deduplication                     │   │
│  │                                                   │   │
│  │  4. Auto-Summarize (if threshold reached)        │   │
│  │     → summarizeIfNeeded({actor, profileId})      │   │
│  │       - Count events                             │   │
│  │       - If >= 50: summarize + prune old events   │   │
│  └──────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────┐
│              Memory Store (memory-store.mjs)            │
│  ┌──────────────────────────────────────────────────┐   │
│  │  8 Core Functions:                               │   │
│  │  • appendEvent()     - Save event with timestamp │   │
│  │  • getRecents()      - Fetch N recent events     │   │
│  │  • semanticSearch()  - Vector similarity search  │   │
│  │  • getSummary()      - Fetch rolling summary     │   │
│  │  • setSummary()      - Store summary             │   │
│  │  • countEvents()     - Count all events          │   │
│  │  • pruneKeepLast()   - Delete old events         │   │
│  │  • clearEvents()     - Delete all events         │   │
│  └──────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────┐
│             Notes Adapter (via Dispatcher)              │
│  ┌──────────────────────────────────────────────────┐   │
│  │  dispatchToolCall({                              │   │
│  │    plugin: 'notes',                              │   │
│  │    instance: 'global_notes',                     │   │
│  │    op: 'note_set|note_get|note_search|...',      │   │
│  │    args: {...}                                   │   │
│  │  }, cfg)                                         │   │
│  └──────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────┘
                           ↓
┌─────────────────────────────────────────────────────────┐
│            Storage (SQLite + ChromaDB-like)             │
│  vectors.db: Semantic search (embeddings)               │
│  notes.db:   Key-value store                            │
└─────────────────────────────────────────────────────────┘
```

## Storage Schema

### Event Keys
```
memory.{actor}.{profileId}.event.{timestamp}
```

**Example:**
```
memory.lubo.smarthome.event.20251029T120534
```

**Value (compact Q+A format):**
```
Q: turn on living room lights | A: I'll turn on the lights...
```

### Summary Keys
```
memory.{actor}.{profileId}.summary
```

**Example:**
```
memory.lubo.smarthome.summary
```

**Value (LLM-generated summary):**
```
User prefers automated lighting schedules. Living room lights: warm white (2700K), 80% brightness after 6 PM. Bedroom: motion-activated nightlight mode. Open question: integrate with weather API for adaptive brightness.
```

### Overlay Keys (Future)
```
memory.{actor}.overlay.{overlayId}.event.{timestamp}
memory.{actor}.overlay.{overlayId}.summary
```

**Use Case:** Temporary context (e.g., troubleshooting session) that merges into profile memory on close.

## Configuration

**File:** `config/assistant.yaml` → `memory` section

```yaml
memory:
  enabled: true                    # Enable/disable memory system
  redact_pii: false                # Redact emails, phones in events
  redact_ips: false                # Redact IP addresses (optional)
  
  # Summarization
  summarize_after: 50              # Auto-summarize after N events
  keep_after_summary: 10           # Keep N recent events after summarization
  summarizer_model: gpt-4o-mini    # OpenAI model for summarization
  summarizer_max_tokens: 400       # Max tokens for summary
  
  # Retrieval
  recency_events: 5                # Number of recent events to include
  semantic_top_k: 3                # Number of semantic matches
  min_score: 0.3                   # Minimum semantic similarity score
  
  # Overlay (future)
  overlay_merge_on_close: true     # Merge overlay memory on close
  overlay_clear_after_merge: true  # Clear overlay after merge
```

## API

### REST Endpoints

#### 1. Get Memory
```http
GET /api/memory?profile={profileId}&actor={actor}&limit={n}
```

**Response:**
```json
{
  "actor": "lubo",
  "profile": "smarthome",
  "summary": "User prefers automated lighting...",
  "events": [
    {
      "key": "memory.lubo.smarthome.event.20251029T120534",
      "value": "Q: turn on lights | A: Done",
      "timestamp": "2025-10-29T12:05:34.123Z",
      "score": 0.85
    }
  ],
  "totalEvents": 42
}
```

#### 2. Clear Memory
```http
DELETE /api/memory?profile={profileId}&actor={actor}
```

**Response:**
```json
{
  "actor": "lubo",
  "profile": "smarthome",
  "deleted": 42,
  "message": "Cleared 42 events"
}
```

#### 3. Trigger Summarization
```http
POST /api/memory/summarize?profile={profileId}&actor={actor}
```

**Response:**
```json
{
  "actor": "lubo",
  "profile": "smarthome",
  "summarized": true,
  "eventsProcessed": 50,
  "eventsPruned": 40,
  "eventsKept": 10,
  "summaryLength": 187
}
```

### Programmatic API

#### Import
```javascript
import { memoryStore, summarizeIfNeeded } from './src/core/memory/index.mjs';
import { buildProfileMemoryFragment } from './src/core/prompt/prompt-builder.mjs';
```

#### Save Event
```javascript
await memoryStore.appendEvent({
  actor: 'lubo',
  profileId: 'smarthome',
  text: 'Q: turn on lights | A: Done',
  cfg
});
```

#### Get Recent Events
```javascript
const events = await memoryStore.getRecents({
  actor: 'lubo',
  profileId: 'smarthome',
  limit: 5,
  cfg
});
// Returns: [{ key, value, timestamp }, ...]
```

#### Semantic Search
```javascript
const matches = await memoryStore.semanticSearch({
  actor: 'lubo',
  profileId: 'smarthome',
  query: 'what is my preferred light color?',
  topK: 3,
  minScore: 0.3,
  cfg
});
// Returns: [{ key, value, timestamp, score }, ...]
```

#### Get Summary
```javascript
const summary = await memoryStore.getSummary({
  actor: 'lubo',
  profileId: 'smarthome',
  cfg
});
// Returns: "User prefers..." or null
```

#### Auto-Summarize
```javascript
await summarizeIfNeeded({
  actor: 'lubo',
  profileId: 'smarthome',
  cfg,
  store: memoryStore
});
// Triggers summarization if event count >= threshold
```

#### Build Memory Fragment (for LLM prompt)
```javascript
const fragment = await buildProfileMemoryFragment(
  'lubo',           // actor
  'smarthome',      // profileId
  'turn on lights', // current user input
  cfg
);
// Returns markdown fragment with summary + ranked events
```

## Features

### 1. PII Redaction (Optional)
```javascript
// Before: "Call me at +421-123-456-789"
// After:  "Call me at [REDACTED_PHONE]"

// Before: "Email: user@example.com"
// After:  "Email: [REDACTED_EMAIL]"

// Before: "Server IP: 192.168.1.100"
// After:  "Server IP: [REDACTED_IP]"  // if redact_ips: true
```

### 2. Deduplication (SHA256)
```javascript
// Two identical events within same session:
// Event 1: "Q: turn on lights | A: Done"  → SHA: a1b2c3d4e5f6...
// Event 2: "Q: turn on lights | A: Done"  → SHA: a1b2c3d4e5f6...
// Result: Only one stored (key uses first 16 chars of SHA)
```

### 3. Combined Scoring
```javascript
// Ranking algorithm for memory fragment:
score = 0.6 * semantic_similarity + 0.4 * recency_weight

// Example:
// Event A: semantic=0.9, recency=0.2 → score = 0.6*0.9 + 0.4*0.2 = 0.62
// Event B: semantic=0.5, recency=0.8 → score = 0.6*0.5 + 0.4*0.8 = 0.62
// Result: Both equally relevant (different reasons)
```

### 4. Rolling Summarization
```javascript
// Flow:
// 1. Accumulate 50 events
// 2. Trigger: summarizeIfNeeded()
// 3. Fetch all 50 events
// 4. Send to OpenAI GPT-4o-mini:
//    "Extract durable facts, preferences, decisions, open questions..."
// 5. Append summary to existing summary (accumulative)
// 6. Delete 40 oldest events, keep 10 most recent
// Result: Compact memory (summary + 10 events) instead of 50 events
```

## Prompt Integration

**Memory fragment format:**
```markdown
## Profile Memory — smarthome

**Summary:**
User prefers automated lighting schedules. Living room lights: warm white (2700K), 80% brightness after 6 PM. Bedroom: motion-activated nightlight mode.

**Recent & Relevant Events:**
1. [2025-10-29 12:05] Q: turn on living room lights | A: Lights on, warm white 80%
2. [2025-10-29 11:30] Q: what's my bedroom light setting? | A: Motion-activated nightlight
3. [2025-10-28 20:15] Q: set living room to 2700K | A: Color temperature updated
```

**Injected into system prompt:**
```javascript
const messages = [
  {
    role: 'system',
    content: baseSystemPrompt + '\n\n' + memoryFragment
  },
  {
    role: 'user',
    content: userInput
  }
];
```

## Performance

### Latency
- **appendEvent:** ~50-100ms (single DB write)
- **getRecents:** ~100-200ms (DB query + sort)
- **semanticSearch:** ~200-400ms (vector search)
- **getSummary:** ~50ms (single DB read)
- **buildProfileMemoryFragment:** ~300-500ms (parallel fetch)
- **summarizeIfNeeded:** ~2-5s (OpenAI API + DB ops)

### Token Usage
- **Memory fragment:** ~100-400 tokens (summary + 8 events)
- **Summarization input:** ~500-1000 tokens (50 events)
- **Summarization output:** ~100-200 tokens (summary)

### Storage
- **Per event:** ~150-300 bytes
- **Per summary:** ~200-500 bytes
- **100 events:** ~20-30 KB

## Testing

**Unit Test:**
```bash
node test/test-memory-store.mjs
```

**Integration Test:**
```bash
# Start server
node src/server.mjs

# Make request (triggers memory load + save)
curl -X POST http://localhost:7777/api/command \
  -H "Content-Type: application/json" \
  -H "Cookie: user_id=lubo" \
  -d '{"input":"turn on lights"}'

# Check memory via API
curl "http://localhost:7777/api/memory?profile=smarthome&actor=lubo"
```

**See:** `docs/MEMORY_TESTING.md` for comprehensive testing guide.

## Known Limitations

1. **Windows Testing:** better-sqlite3 compiled for Linux (test on Raspberry Pi)
2. **Overlay Memory:** Not yet integrated with profile-resolver (storage ready)
3. **CLI Viewer:** Not yet implemented (use API endpoints)

## Future Enhancements

- [ ] Overlay memory integration with profile-resolver
- [ ] CLI memory viewer (`src/cli/memory-viewer.mjs`)
- [ ] Memory analytics dashboard (top queries, summarization stats)
- [ ] Multi-model summarization (fallback to local LLM)
- [ ] Memory export/import (backup/restore)
- [ ] Memory sharing between profiles (family shared knowledge)

## References

- **Implementation:** `src/core/memory/memory-store.mjs`, `memory-summarizer.mjs`
- **Integration:** `src/server.mjs` (lines 200-336, 665-795)
- **Config:** `config/assistant.yaml` → `memory` section
- **Tests:** `test/test-memory-store.mjs`, `docs/MEMORY_TESTING.md`
- **CHANGELOG:** `CHANGELOG.md` → [Unreleased] → Added: Memory System
