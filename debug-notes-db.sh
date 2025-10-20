#!/bin/bash
# Debug notes database

DB="$HOME/assistant-gateway/instances/notes/global_notes/notes.db"

echo "=== All notes ==="
sqlite3 "$DB" "SELECT key, value, tags FROM notes ORDER BY key;"

echo ""
echo "=== Device notes only ==="
sqlite3 "$DB" "SELECT key, value, tags FROM notes WHERE key LIKE '%device%' ORDER BY key;"

echo ""
echo "=== Notes with 'David' in value ==="
sqlite3 "$DB" "SELECT key, value, tags FROM notes WHERE value LIKE '%David%' ORDER BY key;"
