# openwrt Plugin

TODO: Add plugin description

## Capabilities

### `openwrt.example`
TODO: Describe what this capability does

**Input:**
```json
{
  "input": "example value"
}
```

**Output:**
```json
{
  "result": "Processed: example value"
}
```

## Risk Level
`low` - TODO: Update if higher risk

## Configuration

Create `config/instances/openwrt_test.yaml`:

```yaml
driver: openwrt
description: "openwrt test instance"

ops:
  get:
    example: true
```

Register in `config/assistant.yaml`:

```yaml
instances:
  openwrt_test:
    driver: openwrt
    config: ./instances/openwrt_test.yaml
```

## Testing

```bash
# Run conformance tests
npm run test:plugins

# Test via API
curl -X POST http://localhost:7777/api/tool \
  -H "Content-Type: application/json" \
  -d '{
    "plugin": "openwrt",
    "instance": "openwrt_test",
    "op": "example",
    "args": {"input": "test"}
  }'
```
