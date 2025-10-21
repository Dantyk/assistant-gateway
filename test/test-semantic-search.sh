#!/bin/bash
# Debug semantic search

echo "=== Test 1: Vypísať všetky poznámky ==="
curl -s -X POST http://localhost:7777/assistant/api/command \
  -H "Content-Type: application/json" \
  -d '{"input":"vypis vsetky poznamky"}' | jq -r '.reply // .error'

echo ""
echo "=== Test 2: Hľadať David ==="
curl -s -X POST http://localhost:7777/assistant/api/command \
  -H "Content-Type: application/json" \
  -d '{"input":"najdi poznamky o Davidovi"}' | jq -r '.reply // .error'

echo ""
echo "=== Test 3: Prefix search - my-intranet:device_ ==="
curl -s -X POST http://localhost:7777/assistant/api/command \
  -H "Content-Type: application/json" \
  -d '{"input":"vypis poznamky zacinajuce na my-intranet:device_"}' | jq -r '.reply // .error'
