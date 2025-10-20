#!/bin/bash
# Test note deletion workflow

API_URL="http://localhost:7777/assistant/api/command"

echo "=== TEST 1: Vypísanie poznámok ==="
curl -s -X POST "$API_URL" -H "Content-Type: application/json" \
  -d '{"input":"vypíš všetky poznámky"}' | jq -r '.reply'

echo ""
echo "=== TEST 2: Vymazanie jednej poznámky (shopping.reminder) ==="
curl -s -X POST "$API_URL" -H "Content-Type: application/json" \
  -d '{"input":"vymaž poznámku shopping.reminder"}' | jq -r '.reply'

echo ""
echo "=== TEST 3: Kontrola, či bola poznámka vymazaná ==="
curl -s -X POST "$API_URL" -H "Content-Type: application/json" \
  -d '{"input":"vypíš všetky poznámky"}' | jq -r '.reply'
