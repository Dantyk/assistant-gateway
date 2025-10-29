#!/usr/bin/env node
/**
 * Test that adapters can be loaded without instances section
 * Usage: node test/test-adapters-load.mjs
 */

import { loadConfig } from '../src/core/loader.mjs';
import { initDispatcher } from '../src/core/exec/dispatcher.mjs';

console.log('🧪 Testing adapter loading without instances section\n');

// 1. Load config
console.log('1️⃣  Loading config...');
const cfg = loadConfig();
console.log(`   ✅ Config loaded`);
console.log(`   instances section: ${cfg.instances ? 'PRESENT (legacy)' : 'NOT PRESENT'}`);
console.log(`   adapters section: ${cfg.adapters ? 'PRESENT' : 'NOT PRESENT'}`);

if (!cfg.adapters) {
  console.error('   ❌ No adapters section found!');
  process.exit(1);
}

console.log(`   ✅ Adapters defined: ${cfg.adapters.length}\n`);

// 2. List adapters
console.log('2️⃣  Adapter registry:');
for (const adapter of cfg.adapters) {
  console.log(`   - ${adapter.id} (${adapter.type}) - ${adapter.label || 'no label'}`);
}
console.log();

// 3. Initialize dispatcher
console.log('3️⃣  Initializing dispatcher...');
try {
  await initDispatcher(cfg);
  console.log(`   ✅ Dispatcher initialized`);
  
  // Check global registry
  const registry = global.REGISTRY || {};
  const registeredIds = Object.keys(registry);
  console.log(`   ✅ Registered adapters: ${registeredIds.length}`);
  for (const id of registeredIds) {
    console.log(`      - ${id} (${registry[id].type})`);
  }
} catch (error) {
  console.error(`   ❌ Dispatcher init failed:`, error.message);
  process.exit(1);
}

console.log('\n✅ Test completed!');
