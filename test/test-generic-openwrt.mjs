#!/usr/bin/env node
/**
 * Test generic OpenWrt operations (ubus, uci, opkg)
 * Tests system_info, network_interface_status, uci_show operations
 */

import 'dotenv/config';

const SERVER = 'http://localhost:7777';

async function testCommand(input) {
  const res = await fetch(`${SERVER}/api/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  return await res.json();
}

async function main() {
  console.log('🧪 Testing Generic OpenWrt Operations\n');

  // Test 1: System info (ubus call system board)
  console.log('1️⃣ Testing system_info...');
  try {
    const resp = await testCommand('Zavolaj system_info na standardweb');
    console.log('✅ Response:', JSON.stringify(resp, null, 2));
  } catch (err) {
    console.error('❌ Error:', err.message);
  }

  // Test 2: Network interface status (ubus call network.interface.lan status)
  console.log('\n2️⃣ Testing network_interface_status...');
  try {
    const resp = await testCommand('Zavolaj network_interface_status interface=lan na standardweb');
    console.log('✅ Response:', JSON.stringify(resp, null, 2));
  } catch (err) {
    console.error('❌ Error:', err.message);
  }

  // Test 3: UCI show network config
  console.log('\n3️⃣ Testing uci_show section=network...');
  try {
    const resp = await testCommand('Zavolaj uci_show section=network na standardweb');
    console.log('✅ Response:', JSON.stringify(resp, null, 2));
  } catch (err) {
    console.error('❌ Error:', err.message);
  }

  // Test 4: OPKG list installed packages
  console.log('\n4️⃣ Testing opkg_list...');
  try {
    const resp = await testCommand('Zavolaj opkg_list na standardweb');
    console.log('✅ Response:', JSON.stringify(resp, null, 2));
  } catch (err) {
    console.error('❌ Error:', err.message);
  }

  console.log('\n✅ Generic OpenWrt operations test complete!');
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
