# Memory System - Quick Start Guide

## 🚀 5-Minute Setup

### 1. Check Configuration (Already Done)
```bash
grep -A 20 "^memory:" config/assistant.yaml
```

**Should show:**
```yaml
memory:
  enabled: true
  summarize_after: 50
  keep_after_summary: 10
  # ... more settings
```

✅ **Status:** Configuration already added to `config/assistant.yaml`

---

### 2. Start Server
```bash
node src/server.mjs
```

**Look for:**
```
ℹ️  [CONFIG] Memory system: enabled
ℹ️  [CONFIG]   Summarize after: 50 events
🚀 Server listening on port 7777
```

---

### 3. Make Test Request

**Linux/Mac:**
```bash
curl -X POST http://localhost:7777/api/command \
  -H "Content-Type: application/json" \
  -H "Cookie: user_id=lubo" \
  -d '{"input":"turn on living room lights"}'
```

**PowerShell:**
```powershell
Invoke-RestMethod -Uri http://localhost:7777/api/command `
  -Method POST `
  -Headers @{"Cookie"="user_id=lubo"} `
  -ContentType "application/json" `
  -Body '{"input":"turn on living room lights"}'
```

**Expected Logs:**
```
🧠 [MEMORY] Building memory fragment for lubo/smarthome
🧠 [MEMORY] Memory fragment added (234 chars)
[runOneDomain] Processing input for smarthome
🧠 [MEMORY] Saving event for lubo/smarthome
[memory-summarizer] Profile smarthome has 1 events (threshold: 50)
```

---

### 4. Check Saved Memory

**Linux/Mac:**
```bash
curl "http://localhost:7777/api/memory?profile=smarthome&actor=lubo"
```

**PowerShell:**
```powershell
Invoke-RestMethod -Uri "http://localhost:7777/api/memory?profile=smarthome&actor=lubo"
```

**Expected Response:**
```json
{
  "actor": "lubo",
  "profile": "smarthome",
  "summary": null,
  "events": [
    {
      "key": "memory.lubo.smarthome.event.20251029T120534",
      "value": "Q: turn on living room lights... | A: I'll turn on...",
      "timestamp": "2025-10-29T12:05:34.123Z",
      "score": 0.85
    }
  ],
  "totalEvents": 1
}
```

---

### 5. Test Memory Injection

Make another request:

```bash
# Linux/Mac
curl -X POST http://localhost:7777/api/command \
  -H "Content-Type: application/json" \
  -H "Cookie: user_id=lubo" \
  -d '{"input":"what did I ask about lights?"}'

# PowerShell
Invoke-RestMethod -Uri http://localhost:7777/api/command `
  -Method POST `
  -Headers @{"Cookie"="user_id=lubo"} `
  -ContentType "application/json" `
  -Body '{"input":"what did I ask about lights?"}'
```

**Expected:**
- LLM should reference previous conversation about lights
- Server logs should show: `🧠 [MEMORY] Memory fragment added (XXX chars)` with LARGER size

---

## ✅ Success Indicators

1. ✅ Server starts without errors
2. ✅ Logs show `🧠 [MEMORY] Building memory fragment...`
3. ✅ Logs show `🧠 [MEMORY] Saving event...`
4. ✅ API returns events in JSON format
5. ✅ LLM references previous conversations

---

## 🔍 Debugging

### Check Event Count
```bash
curl "http://localhost:7777/api/memory?profile=smarthome&actor=lubo" | grep totalEvents
```

### Check Logs for Errors
```bash
# Look for memory-related errors
grep -i "memory" logs/server.log | grep -i "error"

# Or in real-time
node src/server.mjs 2>&1 | grep -i "memory"
```

### Verify Configuration Loaded
```bash
node -e "
import('./src/core/loader.mjs').then(async m => {
  const cfg = await m.loadConfig();
  console.log('Memory enabled:', cfg.memory?.enabled);
  console.log('Threshold:', cfg.memory?.summarize_after);
});
"
```

---

## 📊 What Happens Next?

### Automatic Memory Lifecycle

1. **Request 1-49:** Events accumulate
   - Each conversation saved as event
   - Memory fragment grows (summary + recents + semantic)

2. **Request 50:** Auto-summarization triggers
   - All 50 events sent to GPT-4o-mini
   - Summary created (~200 chars)
   - 40 oldest events deleted, 10 kept
   - Logs show: `[memory-summarizer] Summarizing 50 events...`

3. **Request 51+:** Compact memory
   - Memory fragment = summary + 10 events + semantic matches
   - Much smaller than 50 individual events

4. **Request 100:** Second summarization
   - Summary updated (accumulated)
   - Another 40 events pruned

---

## 🎯 Next Steps

### Deploy to Production (Raspberry Pi)
```bash
# On development machine
git add .
git commit -F .git/COMMIT_MSG_MEMORY_SYSTEM.txt
git push origin main

# On Raspberry Pi
ssh pi@192.168.1.195
cd assistant-gateway
git pull
node test/test-memory-store.mjs  # Verify on Linux
node src/server.mjs              # Start server
```

### Monitor in Production
```bash
# Watch logs
tail -f logs/server.log | grep "MEMORY"

# Check memory growth
watch -n 60 'curl -s "http://localhost:7777/api/memory?profile=smarthome&actor=lubo" | jq .totalEvents'

# Monitor OpenAI API usage (summarizer calls)
grep "memory-summarizer" logs/server.log | grep "Summarizing"
```

### Optional Enhancements
- [ ] Implement overlay memory (profile-resolver integration)
- [ ] Create CLI viewer: `node src/cli/memory-viewer.mjs --profile=smarthome`
- [ ] Add memory analytics dashboard

---

## 📚 Full Documentation

- **Architecture:** `src/core/memory/README.md`
- **Testing Guide:** `docs/MEMORY_TESTING.md`
- **CHANGELOG:** `CHANGELOG.md` → [Unreleased] → Memory System

---

## ⚡ TL;DR

```bash
# 1. Server already configured ✅
# 2. Start server
node src/server.mjs

# 3. Make request
curl -X POST http://localhost:7777/api/command \
  -H "Content-Type: application/json" \
  -H "Cookie: user_id=lubo" \
  -d '{"input":"test memory"}'

# 4. Verify
curl "http://localhost:7777/api/memory?profile=smarthome&actor=lubo"

# 5. Done! 🎉
```

**Memory system is PRODUCTION-READY!** 🚀
