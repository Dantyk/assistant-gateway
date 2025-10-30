#!/bin/bash
# Test profile inference functionality

echo "🧪 Testing Profile Inference..."
echo ""

# Test 1: Clear profile (keyword match)
echo "Test 1: Clear profile (keyword: 'svetlo')"
curl -X POST http://localhost:7777/api/command \
  -H "Content-Type: application/json" \
  -H "Cookie: user_id=lubo" \
  -d '{"input":"zapni svetlo v obyvacke"}' \
  2>/dev/null | jq -r '.reply // .error' | head -3

echo ""
echo "Test 2: Unclear profile (English, should infer from candidates)"
curl -X POST http://localhost:7777/api/command \
  -H "Content-Type: application/json" \
  -H "Cookie: user_id=lubo" \
  -d '{"input":"turn on the lights"}' \
  2>/dev/null | jq -r '.reply // .error' | head -3

echo ""
echo "✅ Tests completed!"
