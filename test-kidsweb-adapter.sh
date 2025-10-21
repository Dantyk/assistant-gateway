#!/bin/bash
# test-kidsweb-adapter.sh
# Test kidsweb adapter separation

echo "=== Testing Kidsweb Adapter Separation ==="
echo ""

BASE_URL="http://localhost:7777"

echo "1️⃣ Test kids_report (HTTP operation - handled by kidsweb-adapter)"
curl -s -X POST "$BASE_URL/api/chat" \
  -H "Content-Type: application/json" \
  -d '{"message":"kids report top 3","stream":false}' | jq -r '.message'

echo ""
echo "2️⃣ Test system_info (SSH operation - delegated to openwrt-adapter)"
curl -s -X POST "$BASE_URL/api/chat" \
  -H "Content-Type: application/json" \
  -d '{"message":"system info kidsweb router","stream":false}' | jq -r '.message'

echo ""
echo "✅ Test complete!"
