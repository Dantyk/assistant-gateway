#!/bin/bash
# Test original query

curl -s -X POST http://localhost:7777/assistant/api/command \
  -H "Content-Type: application/json" \
  -d '{"input":"Napis zoznam Davidových zariadení"}' | jq -r '.reply // .error'
