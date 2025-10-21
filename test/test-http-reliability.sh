#!/bin/bash
# Test HTTP reliability to OpenWrt router

echo "Testing HTTP reliability: 10 attempts with 1s delay"
echo "Target: http://192.168.1.233/cgi-bin/kidsreport.sh"
echo "----------------------------------------"

success=0
failed=0

for i in {1..10}; do
  echo -n "Try $i: "
  response=$(curl -s -o /dev/null -w '%{http_code}:%{time_total}' --connect-timeout 2 'http://192.168.1.233/cgi-bin/kidsreport.sh?format=json&n=3' 2>&1)
  
  if [[ $response == 200:* ]]; then
    echo "✓ HTTP $response"
    ((success++))
  else
    echo "✗ FAILED - $response"
    ((failed++))
  fi
  
  sleep 1
done

echo "----------------------------------------"
echo "Results: $success success, $failed failed"
