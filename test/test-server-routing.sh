#!/bin/bash
# test/test-server-routing.sh - Test server s novým routerom

cd ~/assistant-gateway

# Kill existing server
pkill -f 'node src/server.mjs' 2>/dev/null
sleep 1

# Start server in background
nohup node src/server.mjs > /tmp/server.log 2>&1 &
SERVER_PID=$!

echo "🚀 Server starting (PID: $SERVER_PID)..."
sleep 5

# Test routing
echo ""
echo "📡 Testing: 'zapni svetlo v kuchyni'"
curl -s -X POST http://localhost:7777/api/command \
  -H 'Content-Type: application/json' \
  -d '{"input":"zapni svetlo v kuchyni"}' | jq '.'

echo ""
echo "📡 Testing: 'zmeň heslo na wifi'"
curl -s -X POST http://localhost:7777/api/command \
  -H 'Content-Type: application/json' \
  -d '{"input":"zmeň heslo na wifi"}' | jq '.'

echo ""
echo "📋 Server log (last 30 lines):"
tail -30 /tmp/server.log

# Keep server running
echo ""
echo "✅ Tests complete. Server still running (PID: $SERVER_PID)"
echo "   To stop: pkill -f 'node src/server.mjs'"
