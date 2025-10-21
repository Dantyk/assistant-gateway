#!/usr/bin/env node
/**
 * Simple test - one command at a time
 */

import 'dotenv/config';

const SERVER = 'http://192.168.1.195:7777';
const input = process.argv[2] || 'system_info';

async function testCommand(input) {
  console.log(`📤 "${input}"`);
  const res = await fetch(`${SERVER}/api/command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  const json = await res.json();
  console.log(`\n📥 Reply:`);
  console.log(json.reply);
  return json;
}

testCommand(input).catch(err => {
  console.error('Error:', err.message);
  process.exit(1);
});
