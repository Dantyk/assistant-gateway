# hello Plugin

TODO: Add plugin description

## Capabilities

### `hello.example`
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

Create `config/instances/hello_test.yaml`:

```yaml
driver: hello
description: "hello test instance"

ops:
  get:
    example: true
```

Register in `config/assistant.yaml`:

```yaml
instances:
  hello_test:
    driver: hello
    config: ./instances/hello_test.yaml
```

## Testing

```bash
# Run conformance tests
npm run test:plugins

# Test via API
curl -X POST http://localhost:7777/api/tool \
  -H "Content-Type: application/json" \
  -d '{
    "plugin": "hello",
    "instance": "hello_test",
    "op": "example",
    "args": {"input": "test"}
  }'
```
