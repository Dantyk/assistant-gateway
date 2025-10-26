# Operations Guide - Assistant Gateway

> Production deployment, monitoring, and troubleshooting guide for Assistant Gateway.

## Table of Contents
1. [Feature Flags](#feature-flags)
2. [Health Checks](#health-checks)
3. [Metrics](#metrics)
4. [Environment Variables](#environment-variables)
5. [Deployment Checklist](#deployment-checklist)
6. [Troubleshooting](#troubleshooting)
7. [Performance Tuning](#performance-tuning)

---

## Feature Flags

Configure features via `config/assistant.yaml`:

```yaml
features:
  planner_routing: true  # Enable capability-based Planner routing (default: true)
  dry_run: false         # When true, returns mock responses without execution
```

### `planner_routing`
- **Default:** `true`
- **Purpose:** Enable new capability-based routing via Planner
- **When to disable:** Only for legacy domain-router testing (DEPRECATED)

### `dry_run`
- **Default:** `false`
- **Purpose:** Preview actions without execution (safe testing mode)
- **Use cases:** Demos, testing, verifying routing logic
- **Response:** Returns `dry_run: true` with planned action details

---

## Health Checks

### Endpoint: `GET /healthz`

Returns system health status including vector DB connectivity.

**Response (healthy):**
```json
{
  "ok": true,
  "timestamp": 1234567890,
  "mode": "chat-completions",
  "vector_db": {
    "ok": true,
    "stats": { "total_embeddings": 42 },
    "journal_mode": "wal"
  }
}
```

**Response (unhealthy - 503):**
```json
{
  "ok": false,
  "timestamp": 1234567890,
  "vector_db": {
    "ok": false,
    "error": "Database query failed"
  }
}
```

**Kubernetes liveness probe:**
```yaml
livenessProbe:
  httpGet:
    path: /healthz
    port: 8088
  initialDelaySeconds: 10
  periodSeconds: 30
```

---

## Metrics

### Endpoint: `GET /metrics`

Prometheus-compatible metrics in text format.

**Available metrics:**

| Metric | Type | Labels | Description |
|--------|------|--------|-------------|
| `assistant_requests_total` | Counter | `action`, `adapter` | Total requests by action type |
| `assistant_errors_total` | Counter | `type` | Total errors by error type |
| `assistant_request_duration_seconds` | Histogram | `route`, `method` | Request latency (p50, p95, p99) |
| `assistant_active_adapters` | Gauge | `type` | Number of active adapters |
| `assistant_rate_limit_tokens` | Gauge | `actor` | Current rate limit tokens per actor |

**Prometheus scrape config:**
```yaml
scrape_configs:
  - job_name: 'assistant-gateway'
    scrape_interval: 15s
    static_configs:
      - targets: ['localhost:8088']
    metrics_path: /metrics
```

**Example queries:**
```promql
# Request rate (per second)
rate(assistant_requests_total[5m])

# Error rate
rate(assistant_errors_total[5m])

# p95 latency
histogram_quantile(0.95, rate(assistant_request_duration_seconds_bucket[5m]))

# Active adapters
assistant_active_adapters{type="all"}
```

---

## Environment Variables

### Core Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `OPENAI_API_KEY` | *(required)* | OpenAI API key for LLM |
| `PORT` | `8088` | HTTP server port |
| `LOG_LEVEL` | `info` | Log verbosity (`debug`, `info`, `warn`, `error`) |
| `LOG_FORMAT` | `text` | Log format (`text`, `json`) |

### Logging

**Development (human-readable):**
```bash
export LOG_LEVEL=debug
export LOG_FORMAT=text
node src/server.mjs
```

**Production (structured JSON):**
```bash
export LOG_LEVEL=info
export LOG_FORMAT=json
node src/server.mjs | tee logs/app.log
```

### Performance Tuning

**Database pragmas (SQLite):**
- WAL mode: Enabled by default (better concurrency)
- Synchronous: `NORMAL` (balance safety vs speed)
- Cache size: 64MB

**Rate limiting (configured in `assistant.yaml`):**
```yaml
rate_limit:
  capacity: 20           # Max tokens per actor bucket
  refill_rate: 2         # Tokens added per refill
  refill_interval: 1000  # Refill every 1 second
```

---

## Deployment Checklist

### Pre-deployment

- [ ] Set `OPENAI_API_KEY` in environment or secrets
- [ ] Review `config/assistant.yaml` for production values
- [ ] Enable `LOG_FORMAT=json` for log aggregation
- [ ] Configure Prometheus scraping for `/metrics`
- [ ] Set up health check monitoring for `/healthz`
- [ ] Review rate limits and adjust if needed
- [ ] Enable confirmation gate for risky operations

### Post-deployment

- [ ] Verify `/healthz` returns 200 OK
- [ ] Check `/metrics` for baseline metrics
- [ ] Test basic note CRUD: `curl -X POST http://localhost:8088/api/command -d '{"input": "Zapamätaj si: test"}'`
- [ ] Run smoke tests: `node scripts/smoke-e2e.mjs`
- [ ] Monitor error rates in first 24h
- [ ] Review logs for warnings or errors

### Docker Deployment

**Example Dockerfile:**
```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY . .
EXPOSE 8088
ENV LOG_FORMAT=json
ENV LOG_LEVEL=info
CMD ["node", "src/server.mjs"]
```

**Docker Compose:**
```yaml
version: '3.8'
services:
  assistant:
    build: .
    ports:
      - "8088:8088"
    environment:
      - OPENAI_API_KEY=${OPENAI_API_KEY}
      - LOG_FORMAT=json
      - LOG_LEVEL=info
    volumes:
      - ./data:/app/data
      - ./vectors.db:/app/vectors.db
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8088/healthz"]
      interval: 30s
      timeout: 5s
      retries: 3
```

---

## Troubleshooting

### Common Issues

#### 1. Health check fails (vector_db.ok = false)

**Symptoms:**
```json
{
  "ok": false,
  "vector_db": { "ok": false, "error": "Database query failed" }
}
```

**Solutions:**
- Check `vectors.db` file permissions
- Verify SQLite is installed
- Check disk space: `df -h`
- Restart server to reinitialize DB

#### 2. High error rate

**Check metrics:**
```bash
curl http://localhost:8088/metrics | grep assistant_errors_total
```

**Common causes:**
- Missing `OPENAI_API_KEY`
- Rate limit exceeded (429 errors)
- Adapter instances offline (OpenWrt/OpenHAB)

**Debugging:**
```bash
# Enable debug logs
export LOG_LEVEL=debug
node src/server.mjs
```

#### 3. Slow response times

**Check latency metrics:**
```promql
histogram_quantile(0.95, rate(assistant_request_duration_seconds_bucket[5m]))
```

**Performance tuning:**
- Enable profile cache (15s TTL, already enabled)
- Review rate limiting settings
- Check vector DB size: `sqlite3 vectors.db "SELECT COUNT(*) FROM embeddings;"`
- Consider increasing `rate_limit.capacity`

#### 4. Rate limit errors (429)

**Symptoms:**
```json
{
  "ok": false,
  "error": "Rate limit exceeded. Skús to znova o chvíľu.",
  "httpStatus": 429,
  "retryAfter": 1
}
```

**Solutions:**
- Wait for token bucket to refill
- Increase `rate_limit.capacity` in config
- Reduce `rate_limit.refill_interval` for faster recovery

#### 5. Confirmation gate blocking actions

**Note:** Confirmation gate runs in **dispatcher** (not planner), checking capability IDs after routing.

**Symptoms:**
```json
{
  "ok": false,
  "action": "ask_confirmation",
  "message": "Táto akcia je riziková (firewall.set). Naozaj to chceš urobiť?",
  "httpStatus": 412
}
```

**HTTP Status:** `412 Precondition Failed` - indicates user confirmation is required before execution.

**Solutions:**
- User must explicitly confirm risky actions
- Disable confirmation gate: `planner.confirmation.enabled: false`
- Remove capability from `confirmation.requiredFor` list

---

## Performance Tuning

### Vector DB Optimization

**Pragmas applied automatically:**
- `journal_mode = WAL` (Write-Ahead Logging)
- `synchronous = NORMAL` (balanced durability)
- `cache_size = -64000` (64MB cache)
- `temp_store = MEMORY` (in-memory temp tables)

**Manual vacuum (if DB grows large):**
```bash
sqlite3 vectors.db "VACUUM;"
```

### Rate Limiting

**Per-actor token bucket:**
- Each actor gets own bucket (default: 20 tokens)
- Refills at 2 tokens/second
- Adjust in `config/assistant.yaml`

**For high-traffic deployments:**
```yaml
rate_limit:
  capacity: 50          # Increase max tokens
  refill_rate: 5        # Faster refill
  refill_interval: 1000 # Keep at 1 second
```

### Caching

**Profile cache:**
- LRU cache with 15s TTL
- Max 100 entries
- Reduces notes DB lookups

**To disable caching (testing):**
- Set TTL to 0 in `src/core/auth/profile-cache.mjs`

---

## Monitoring Dashboard

### Key Metrics to Monitor

1. **Request Rate:** `rate(assistant_requests_total[5m])`
2. **Error Rate:** `rate(assistant_errors_total[5m])`
3. **Latency (p95):** `histogram_quantile(0.95, rate(assistant_request_duration_seconds_bucket[5m]))`
4. **Health Status:** `/healthz` response code
5. **Active Adapters:** `assistant_active_adapters{type="all"}`

### Alerts

**High error rate:**
```promql
rate(assistant_errors_total[5m]) > 1
```

**High latency:**
```promql
histogram_quantile(0.95, rate(assistant_request_duration_seconds_bucket[5m])) > 5
```

**Service down:**
```promql
up{job="assistant-gateway"} == 0
```

---

## Support

For issues and questions:
- Check logs: `docker logs assistant-gateway`
- Review `/healthz` and `/metrics` endpoints
- Run smoke tests: `node scripts/smoke-e2e.mjs`
- Enable debug logging: `LOG_LEVEL=debug`

---

**Last updated:** 2025-01-27  
**Version:** 1.0.0
