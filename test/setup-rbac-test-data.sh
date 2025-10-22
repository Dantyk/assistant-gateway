#!/bin/bash
# Set up test data for RBAC role resolution

BASE_URL="http://localhost:7777"
NOTES_API="${BASE_URL}/api/command"

echo "=== Setting up RBAC test data in global_notes ==="
echo ""

# 1. Create admins_list
echo "1. Creating admins_list..."
curl -s -X POST "${NOTES_API}" \
  -H "Content-Type: application/json" \
  -H "X-Instance: global_notes" \
  -d '{
    "input": "ulož do admins_list zoznam: lubo, admin, root",
    "actor": "system"
  }' | jq -r '.response // .error'
echo ""

# Alternative: Direct note creation
echo "1b. Creating admins_list as JSON array..."
curl -s -X POST "${NOTES_API}" \
  -H "Content-Type: application/json" \
  -H "X-Instance: global_notes" \
  -d '{
    "input": "vytvor poznámku admins_list s hodnotou [\"lubo\", \"admin\", \"root\"]",
    "actor": "system"
  }' | jq -r '.response // .error'
echo ""

# 2. Create profile for parent (mama)
echo "2. Creating parent profile (mama)..."
curl -s -X POST "${NOTES_API}" \
  -H "Content-Type: application/json" \
  -H "X-Instance: global_notes" \
  -d '{
    "input": "ulož do profile.mama.is_parent hodnotu true",
    "actor": "system"
  }' | jq -r '.response // .error'
echo ""

# 3. Create profile for kid (danka)
echo "3. Creating kid profile (danka)..."
curl -s -X POST "${NOTES_API}" \
  -H "Content-Type: application/json" \
  -H "X-Instance: global_notes" \
  -d '{
    "input": "ulož do profile.danka.is_kid hodnotu true",
    "actor": "system"
  }' | jq -r '.response // .error'
echo ""

# 4. Create guest_cidr list
echo "4. Creating guest_cidr list..."
curl -s -X POST "${NOTES_API}" \
  -H "Content-Type: application/json" \
  -H "X-Instance: global_notes" \
  -d '{
    "input": "vytvor poznámku guest_cidr s hodnotou [\"192.168.1.0/24\", \"10.0.0.0/8\"]",
    "actor": "system"
  }' | jq -r '.response // .error'
echo ""

echo "=== Verifying test data ==="
echo ""

# Verify admins_list
echo "Verifying admins_list:"
curl -s -X POST "${NOTES_API}" \
  -H "Content-Type: application/json" \
  -H "X-Instance: global_notes" \
  -d '{
    "input": "zobraz poznámku admins_list",
    "actor": "system"
  }' | jq -r '.response // .error'
echo ""

# Verify parent profile
echo "Verifying mama profile:"
curl -s -X POST "${NOTES_API}" \
  -H "Content-Type: application/json" \
  -H "X-Instance: global_notes" \
  -d '{
    "input": "zobraz profile.mama",
    "actor": "system"
  }' | jq -r '.response // .error'
echo ""

# Verify kid profile
echo "Verifying danka profile:"
curl -s -X POST "${NOTES_API}" \
  -H "Content-Type: application/json" \
  -H "X-Instance: global_notes" \
  -d '{
    "input": "zobraz profile.danka",
    "actor": "system"
  }' | jq -r '.response // .error'
echo ""

echo "=== Test data setup complete ==="
echo ""
echo "Note: You may need to use the notes plugin directly or create notes manually"
echo "if the natural language commands don't work as expected."
echo ""
echo "Direct SQL approach (if needed):"
echo "  sqlite3 vectors.db \"INSERT INTO notes (key, value, actor) VALUES ('admins_list', '[\\\"lubo\\\",\\\"admin\\\",\\\"root\\\"]', 'system');\""
echo "  sqlite3 vectors.db \"INSERT INTO notes (key, value, actor) VALUES ('profile.mama.is_parent', 'true', 'system');\""
echo "  sqlite3 vectors.db \"INSERT INTO notes (key, value, actor) VALUES ('profile.danka.is_kid', 'true', 'system');\""
