#!/usr/bin/env node
/**
 * Test default instance selection behavior
 * AI should use first instance (kidsweb) as default when not specified
 */

import 'dotenv/config';

const SERVER = 'http://192.168.1.195:7777';

async function testCommand(input) {
  console.log(`\n📤 Input: "${input}"`);
  const res = await fetch(`${SERVER}/api/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  const json = await res.json();
  console.log(`📥 Reply: ${json.reply}`);
  return json;
}

async function main() {
  console.log('🧪 Testing Default Instance Selection\n');
  console.log('Expected: AI should use kidsweb (default) and NOT ask which instance to use\n');

  // Test 1: system_info without instance
  await testCommand('system_info');

  // Test 2: detsky internet - system_info (explicit)
  await testCommand('detsky internet - system_info');

  // Test 3: system_info again (should remember kidsweb from test 2)
  await testCommand('system_info');

  console.log('\n✅ Test complete!');
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
