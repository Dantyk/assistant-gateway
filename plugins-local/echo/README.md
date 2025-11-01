# Echo Plugin

Minimálny vzorový plugin pre assistant-gateway demonštrujúci plugin architektúru.

## Capabilities

### `echo.say`
Vráti zadaný text späť s timestamp.

**Input:**
```json
{
  "text": "Hello World"
}
```

**Output:**
```json
{
  "text": "Hello World",
  "timestamp": "2025-11-01T12:34:56.789Z"
}
```

### `echo.reverse`
Obráti zadaný text.

**Input:**
```json
{
  "text": "Hello"
}
```

**Output:**
```json
{
  "reversed": "olleH"
}
```

## Risk Level
`low` - Read-only operácie bez vedľajších efektov.

## Testing

```bash
# Test via API
curl -X POST http://localhost:3210/api/tool \
  -H "Content-Type: application/json" \
  -d '{
    "plugin": "echo",
    "instance": "echo_test",
    "op": "say",
    "args": {"text": "Hello from echo plugin!"}
  }'
```

## Manifest Structure
- `name`: Plugin identifier (lowercase, alphanumeric)
- `version`: Semver version (1.0.0)
- `apiVersion`: Gateway API compatibility (^1.0)
- `capabilities`: Array of operations with schemas
- `riskLevel`: Security classification (low/medium/high)
