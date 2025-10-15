#!/usr/bin/env node

// Simple test without external dependencies

import { loadConfig } from './src/core/loader.mjs';
import { initDispatcher, dispatchToolCall } from './src/core/exec/dispatcher.mjs';

console.log('🧪 Testing new routing rules...\n');

async function testNewRouting() {
  try {
    const cfg = await loadConfig('./assistant.config.yaml');
    await initDispatcher(cfg);
    
    console.log('🔍 Testing: "všetky poznámky zo všetkých domén"');
    const result1 = await dispatchToolCall({
      plugin: 'notes',
      instance: 'global_notes',
      op: 'notes_list',
      args: { limit: 5 }
    }, cfg);
    
    if (result1.ok) {
      console.log('✅ global_notes result:');
      result1.items?.forEach(item => {
        console.log(`  • ${item.key} (${item.category})`);
      });
    } else {
      console.log('❌ Error:', result1.error);
    }
    
    console.log('\n🔍 Testing: "zobraz poznámky" (smarthome-specific)');
    const result2 = await dispatchToolCall({
      plugin: 'notes',
      instance: 'smarthome_notes', 
      op: 'notes_list',
      args: { limit: 3 }
    }, cfg);
    
    if (result2.ok) {
      console.log('✅ smarthome_notes result:');
      result2.items?.forEach(item => {
        console.log(`  • ${item.key} (${item.category})`);
      });
    } else {
      console.log('❌ Error:', result2.error);
    }
    
  } catch (error) {
    console.error('❌ Error:', error);
  }
}

testNewRouting();