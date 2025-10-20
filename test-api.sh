#!/bin/bash
# Test API endpoint with kids_report command

echo "Testing AI assistant API..."
echo "URL: http://localhost:7777/assistant/api/command"
echo "Command: kids_report v detskej sieti"
echo "----------------------------------------"

curl -s -X POST http://localhost:7777/assistant/api/command \
  -H "Content-Type: application/json" \
  -d '{"input":"kids_report v detskej sieti"}' | jq -r '.reply // .error'
