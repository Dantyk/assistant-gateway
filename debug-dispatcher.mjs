#!/usr/bin/env node

// Test dispatcher registration

import { loadConfig } from './src/core/loader.mjs';
import { initDispatcher, dispatchToolCall } from './src/core/exec/dispatcher.mjs';

console.log('🧪 Testing Dispatcher registration...\n');

async function testDispatcher() {
  try {
    const cfg = await loadConfig('./assistant.config.yaml');
    
    // Initialize dispatcher with notes instances
    const notesInstances = cfg.plugins?.filter(inst => inst.type === 'notes') || [];
    console.log('📋 Notes instances found:');
    notesInstances.forEach(inst => {
      console.log(`  - ${inst.id}: type=${inst.type}, path=${inst.path}`);
    });
    
    await initDispatcher(cfg, { onlyInstances: notesInstances.map(inst => inst.id) });
    console.log('✅ Dispatcher initialized');
    
    // Debug registered instances
    console.log('\n🔍 Checking registered instances...');
    console.log('Plugins configuration:', cfg.plugins?.map(inst => `${inst.id} (${inst.type})`));
    console.log('Only instances filter:', notesInstances.map(inst => inst.id));
    
    // Test tool call to smarthome_notes
    console.log('\n🔧 Testing dispatchToolCall to smarthome_notes:');
    const result1 = await dispatchToolCall({
      plugin: 'notes',
      instance: 'smarthome_notes',
      op: 'notes_list',
      args: {}
    }, cfg);
    console.log('✅ Result 1:', JSON.stringify(result1, null, 2));
    
    // Test tool call to global_notes
    console.log('\n🔧 Testing dispatchToolCall to global_notes:');
    const result2 = await dispatchToolCall({
      plugin: 'notes',
      instance: 'global_notes', 
      op: 'notes_list',
      args: {}
    }, cfg);
    console.log('✅ Result 2:', JSON.stringify(result2, null, 2));
    
  } catch (error) {
    console.error('❌ Error:', error);
  }
}

testDispatcher();