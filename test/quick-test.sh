#!/bin/bash
cd ~/assistant-gateway
pkill -f server.mjs
sleep 2
nohup node src/server.mjs > /tmp/srv.log 2>&1 &
sleep 5
curl -s -X POST http://localhost:7777/api/command -H 'Content-Type: application/json' -d '{"input":"zapni svetlo"}'
echo ""
tail -40 /tmp/srv.log
