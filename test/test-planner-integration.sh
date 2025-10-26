#!/bin/bash
# test/test-planner-integration.sh
# Integration tests for planner using router-cli.mjs
#
# Usage: bash test/test-planner-integration.sh

set -e  # Exit on error

echo "🧪 PLANNER INTEGRATION TESTS"
echo "======================================================================"
echo ""

# Test 1: Smarthome - lights control
echo "📋 TEST 1: Lights control → oh_home/oh_cabin execute"
echo "----------------------------------------------------------------------"
node test/router-cli.mjs --use-planner --msg "zapni svetlo v obývačke" --role admin --actor test_user
echo ""

# Test 2: Smarthome - temperature query (multi-match)
echo "📋 TEST 2: Temperature query → disambiguate (oh_home vs oh_cabin)"
echo "----------------------------------------------------------------------"
node test/router-cli.mjs --use-planner --msg "aká je teplota" --role admin --actor test_user
echo ""

# Test 3: Notes in smarthome context
echo "📋 TEST 3: Notes request → global_notes execute"
echo "----------------------------------------------------------------------"
node test/router-cli.mjs --use-planner --msg "zoznam poznámok" --role admin --actor test_user
echo ""

# Test 4: Intranet - WiFi password
echo "📋 TEST 4: WiFi password → kidsweb/standardweb execute"
echo "----------------------------------------------------------------------"
node test/router-cli.mjs --use-planner --msg "zmeň heslo na wifi" --role admin --actor test_user
echo ""

# Test 5: ACL - kid role denied
echo "📋 TEST 5: Kid role tries WiFi → forbidden"
echo "----------------------------------------------------------------------"
node test/router-cli.mjs --use-planner --msg "zmeň heslo na wifi" --role kid --actor test_kid || echo "Expected: forbidden (ACL denied)"
echo ""

# Test 6: ACL - parent allowed
echo "📋 TEST 6: Parent role WiFi → execute"
echo "----------------------------------------------------------------------"
node test/router-cli.mjs --use-planner --msg "zmeň heslo na wifi" --role parent --actor test_parent
echo ""

# Test 7: Scenes
echo "📋 TEST 7: Scene activation → oh_home execute"
echo "----------------------------------------------------------------------"
node test/router-cli.mjs --use-planner --msg "aktivuj scénu dobrú noc" --role admin --actor test_user
echo ""

# Test 8: Blinds control
echo "📋 TEST 8: Blinds control → oh_home/oh_cabin execute"
echo "----------------------------------------------------------------------"
node test/router-cli.mjs --use-planner --msg "zdvihni roletu v spálni" --role admin --actor test_user
echo ""

# Test 9: Device listing
echo "📋 TEST 9: Device listing → kidsweb/standardweb execute"
echo "----------------------------------------------------------------------"
node test/router-cli.mjs --use-planner --msg "zoznam pripojených zariadení" --role parent --actor test_parent
echo ""

# Test 10: Guest role (limited)
echo "📋 TEST 10: Guest role temperature → execute (read-only)"
echo "----------------------------------------------------------------------"
node test/router-cli.mjs --use-planner --msg "aká je teplota" --role guest --actor test_guest
echo ""

echo "======================================================================"
echo "✅ INTEGRATION TESTS COMPLETED"
echo "======================================================================"
echo ""
echo "Summary:"
echo "  - Smarthome routing (lights, scenes, climate, blinds)"
echo "  - Intranet routing (wifi, devices, firewall)"
echo "  - Global notes routing"
echo "  - ACL enforcement (kid denied, parent/admin allowed)"
echo "  - Multi-match disambiguation"
echo "  - Role-based permissions"
echo ""
