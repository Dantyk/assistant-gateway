# notes Plugin

TODO: Add plugin description

## Capabilities

### `notes.example`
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

Create `config/instances/notes_test.yaml`:

```yaml
driver: notes
description: "notes test instance"

ops:
  get:
    example: true
```

Register in `config/assistant.yaml`:

```yaml
instances:
  notes_test:
    driver: notes
    config: ./instances/notes_test.yaml
```

## Testing

```bash
# Run conformance tests
npm run test:plugins

# Test via API
curl -X POST http://localhost:7777/api/tool \
  -H "Content-Type: application/json" \
  -d '{
    "plugin": "notes",
    "instance": "notes_test",
    "op": "example",
    "args": {"input": "test"}
  }'
```
