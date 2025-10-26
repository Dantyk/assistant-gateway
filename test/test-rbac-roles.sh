#!/bin/bash
# Test role resolution and capability-based ACL

BASE_URL="http://localhost:7777"
API="${BASE_URL}/api/command"

echo "=== RBAC Role Resolution Tests (Capability-based) ==="
echo ""

# Test 1: Admin role (via X-User-ID header matching admins_list)
echo "1. Testing admin role (X-User-ID: lubo) - lights control"
RESULT=$(curl -s -X POST "${API}" \
  -H "Content-Type: application/json" \
  -H "X-User-ID: lubo" \
  -d '{"input": "zapni svetlo v obývačke"}')
ACTION=$(echo "$RESULT" | jq -r '.action // "unknown"')
ADAPTER=$(echo "$RESULT" | jq -r '.selectedAdapterId // "none"')
echo "   Action: $ACTION, Adapter: $ADAPTER"
echo ""

# Test 2: Parent role (via global_notes profile) - wifi password change
echo "2. Testing parent role (X-User-ID: mama) - wifi password"
RESULT=$(curl -s -X POST "${API}" \
  -H "Content-Type: application/json" \
  -H "X-User-ID: mama" \
  -d '{"input": "zmeň heslo na wifi"}')
ACTION=$(echo "$RESULT" | jq -r '.action // "unknown"')
ADAPTER=$(echo "$RESULT" | jq -r '.selectedAdapterId // "none"')
echo "   Action: $ACTION, Adapter: $ADAPTER"
echo ""

# Test 3: Kid role (via global_notes profile) - should be forbidden for lights.set
echo "3. Testing kid role (X-User-ID: danka) - lights control (should be FORBIDDEN)"
RESULT=$(curl -s -X POST "${API}" \
  -H "Content-Type: application/json" \
  -H "X-User-ID: danka" \
  -d '{"input": "zapni svetlo"}')
ACTION=$(echo "$RESULT" | jq -r '.action // "unknown"')
CAPABILITY=$(echo "$RESULT" | jq -r '.capabilityId // "none"')
echo "   Action: $ACTION, Capability: $CAPABILITY"
if [ "$ACTION" = "forbidden" ]; then
  echo "   ✓ PASS: Kid correctly forbidden from lights.set"
else
  echo "   ✗ FAIL: Expected action=forbidden, got $ACTION"
fi
echo ""

# Test 4: Guest role (no header, IP-based) - should be forbidden
echo "4. Testing guest role (no X-User-ID header) - should be FORBIDDEN"
RESULT=$(curl -s -X POST "${API}" \
  -H "Content-Type: application/json" \
  -d '{"input": "zapni svetlo"}')
ACTION=$(echo "$RESULT" | jq -r '.action // "unknown"')
echo "   Action: $ACTION"
if [ "$ACTION" = "forbidden" ] || [ "$ACTION" = "no_capability" ]; then
  echo "   ✓ PASS: Guest correctly denied"
else
  echo "   ✗ FAIL: Expected forbidden/no_capability, got $ACTION"
fi
echo ""

# Test 5: Cookie-based admin - blinds control
echo "5. Testing admin via cookie (user_id=lubo) - blinds control"
RESULT=$(curl -s -X POST "${API}" \
  -H "Content-Type: application/json" \
  -H "Cookie: user_id=lubo" \
  -d '{"input": "zdvihni rolety"}')
ACTION=$(echo "$RESULT" | jq -r '.action // "unknown"')
ADAPTER=$(echo "$RESULT" | jq -r '.selectedAdapterId // "none"')
echo "   Action: $ACTION, Adapter: $ADAPTER"
echo ""

echo "=== Tests Complete ==="
echo ""
echo "Expected results:"
echo "  1. Admin (lubo) → action=execute, adapter=oh_home (allowed)"
echo "  2. Parent (mama) → action=execute, adapter=kidsweb (allowed)"
echo "  3. Kid (danka) → action=forbidden, capabilityId=lights.set"
echo "  4. Guest → action=forbidden or no_capability"
echo "  5. Admin via cookie → action=execute, adapter=oh_home (allowed)"
echo ""
echo "Migration notes:"
echo "  - OLD: checked .domain field (my-smarthome, my-intranet, general)"
echo "  - NEW: checks .action field (execute, forbidden, no_capability, disambiguate)"
echo "  - NEW: checks .selectedAdapterId (oh_home, kidsweb, etc.)"
echo "  - NEW: checks .capabilityId (lights.set, wifi.password, etc.)"
