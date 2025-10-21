#!/usr/bin/env node
/**
 * Test persistent instance selection via notes
 * 
 * Scenario:
 * 1. User specifies "standardny internet" → should save to notes
 * 2. User asks without specification → should use saved "standardweb"
 * 3. User specifies "detsky internet" → should update notes
 * 4. User asks without specification → should use saved "kidsweb"
 */

import 'dotenv/config';

const SERVER = 'http://192.168.1.195:7777';

async function testCommand(input) {
  console.log(`\n📤 "${input}"`);
  const res = await fetch(`${SERVER}/api/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  const json = await res.json();
  console.log(`📥 ${json.reply.substring(0, 200)}...`);
  return json;
}

async function main() {
  console.log('🧪 Testing Persistent Instance Selection via Notes\n');
  console.log('═'.repeat(60));

  // Test 1: Specify standardweb explicitly
  console.log('\n1️⃣ TEST: "standardny internet - system_info"');
  console.log('Expected: Save "standardweb" to notes, execute system_info');
  await testCommand('standardny internet - system_info');

  // Test 2: No specification - should use saved standardweb
  console.log('\n2️⃣ TEST: "system_info" (no instance specified)');
  console.log('Expected: Load "standardweb" from notes, execute system_info');
  await testCommand('system_info');

  // Test 3: Specify kidsweb explicitly
  console.log('\n3️⃣ TEST: "detsky internet - system_info"');
  console.log('Expected: Save "kidsweb" to notes, execute system_info');
  await testCommand('detsky internet - system_info');

  // Test 4: No specification - should use saved kidsweb
  console.log('\n4️⃣ TEST: "system_info" (no instance specified)');
  console.log('Expected: Load "kidsweb" from notes, execute system_info');
  await testCommand('system_info');

  console.log('\n═'.repeat(60));
  console.log('✅ Persistent instance selection test complete!');
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
