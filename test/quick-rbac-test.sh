#!/bin/bash
# Quick RBAC test

echo "Testing admin role (X-User-ID: lubo)..."
curl -X POST http://localhost:7777/api/command \
  -H "Content-Type: application/json" \
  -H "X-User-ID: lubo" \
  -d '{"input": "zapni svetlo"}' 2>/dev/null | jq -r '.domain // .error // "no domain/error"'

sleep 1
echo ""
echo "Checking logs for role..."
tail -40 /tmp/assistant-gateway.log | grep -A 2 "Resolved role"
