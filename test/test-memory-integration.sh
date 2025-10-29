#!/bin/bash
# Quick memory test - sends request and checks for memory logs

echo "🧪 Testing Memory System Integration..."
echo ""
echo "1️⃣  Starting server in background..."

# Kill any existing server
pkill -f "node src/server.mjs" 2>/dev/null

# Start server and capture logs
node src/server.mjs > /tmp/memory-test.log 2>&1 &
SERVER_PID=$!
echo "   Server PID: $SERVER_PID"

# Wait for server to start
echo "2️⃣  Waiting for server to start..."
sleep 5

# Check if server is running
if ! kill -0 $SERVER_PID 2>/dev/null; then
  echo "❌ Server failed to start!"
  cat /tmp/memory-test.log
  exit 1
fi

echo "3️⃣  Sending test request..."
curl -X POST http://localhost:7777/api/command \
  -H "Content-Type: application/json" \
  -H "Cookie: user_id=lubo" \
  -d '{"input":"turn on living room lights"}' \
  > /tmp/memory-response.json 2>&1

echo ""
echo "4️⃣  Checking server logs for memory operations..."
echo ""

# Check for memory fragment building
if grep -q "🧠 \[MEMORY\] Building memory fragment" /tmp/memory-test.log; then
  echo "✅ Memory fragment building: FOUND"
  grep "🧠 \[MEMORY\] Building memory fragment" /tmp/memory-test.log | tail -1
else
  echo "❌ Memory fragment building: NOT FOUND"
fi

# Check for memory fragment added
if grep -q "🧠 \[MEMORY\] Memory fragment added" /tmp/memory-test.log; then
  echo "✅ Memory fragment injection: FOUND"
  grep "🧠 \[MEMORY\] Memory fragment added" /tmp/memory-test.log | tail -1
else
  echo "❌ Memory fragment injection: NOT FOUND"
fi

# Check for event saving
if grep -q "🧠 \[MEMORY\] Saving event" /tmp/memory-test.log; then
  echo "✅ Event saving: FOUND"
  grep "🧠 \[MEMORY\] Saving event" /tmp/memory-test.log | tail -1
else
  echo "❌ Event saving: NOT FOUND"
fi

# Check for summarization check
if grep -q "\[memory-summarizer\] Profile" /tmp/memory-test.log; then
  echo "✅ Summarization check: FOUND"
  grep "\[memory-summarizer\] Profile" /tmp/memory-test.log | tail -1
else
  echo "❌ Summarization check: NOT FOUND"
fi

echo ""
echo "5️⃣  Checking response..."
if [ -s /tmp/memory-response.json ]; then
  echo "✅ Response received:"
  cat /tmp/memory-response.json | jq -r '.reply' 2>/dev/null || cat /tmp/memory-response.json
else
  echo "❌ No response received"
fi

echo ""
echo "6️⃣  Fetching saved memory via API..."
curl -s "http://localhost:7777/api/memory?profile=smarthome&actor=lubo" | jq '.' 2>/dev/null

echo ""
echo "7️⃣  Cleanup..."
kill $SERVER_PID 2>/dev/null
sleep 2

echo ""
echo "📋 Summary:"
echo "   Full logs: /tmp/memory-test.log"
echo "   Response: /tmp/memory-response.json"
echo ""

# Final check
if grep -q "🧠 \[MEMORY\]" /tmp/memory-test.log; then
  echo "🎉 Memory system is ACTIVE!"
  exit 0
else
  echo "⚠️  Memory system NOT detected in logs"
  echo "   Check /tmp/memory-test.log for details"
  exit 1
fi
