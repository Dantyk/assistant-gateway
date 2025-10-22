#!/bin/bash
# Test role resolution and RBAC filtering

BASE_URL="http://localhost:7777"
API="${BASE_URL}/api/command"

echo "=== RBAC Role Resolution Tests ==="
echo ""

# Test 1: Admin role (via X-User-ID header matching admins_list)
echo "1. Testing admin role (X-User-ID: lubo)"
curl -s -X POST "${API}" \
  -H "Content-Type: application/json" \
  -H "X-User-ID: lubo" \
  -d '{"input": "zapni svetlo v obývačke"}' | jq -r '.domain // .error'
echo ""

# Test 2: Parent role (via global_notes profile)
echo "2. Testing parent role (X-User-ID: mama)"
curl -s -X POST "${API}" \
  -H "Content-Type: application/json" \
  -H "X-User-ID: mama" \
  -d '{"input": "zmeň heslo na wifi"}' | jq -r '.domain // .error'
echo ""

# Test 3: Kid role (via global_notes profile)
echo "3. Testing kid role (X-User-ID: danka - should be filtered)"
curl -s -X POST "${API}" \
  -H "Content-Type: application/json" \
  -H "X-User-ID: danka" \
  -d '{"input": "zapni svetlo"}' | jq -r '.domain // .error'
echo ""

# Test 4: Guest role (no header, IP-based)
echo "4. Testing guest role (no X-User-ID header - should be filtered)"
curl -s -X POST "${API}" \
  -H "Content-Type: application/json" \
  -d '{"input": "zapni svetlo"}' | jq -r '.domain // .error'
echo ""

# Test 5: Cookie-based admin
echo "5. Testing admin via cookie (user_id=lubo)"
curl -s -X POST "${API}" \
  -H "Content-Type: application/json" \
  -H "Cookie: user_id=lubo" \
  -d '{"input": "zdvihni rolety"}' | jq -r '.domain // .error'
echo ""

echo "=== Tests Complete ==="
echo ""
echo "Expected results:"
echo "  1. Admin (lubo) → my-smarthome (allowed)"
echo "  2. Parent (mama) → my-intranet (allowed)"
echo "  3. Kid (danka) → general or error (filtered from my-smarthome)"
echo "  4. Guest → general or error (filtered from my-smarthome/my-intranet)"
echo "  5. Admin via cookie → my-smarthome (allowed)"
