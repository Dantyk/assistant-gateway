#!/usr/bin/env node

// Test tool calling mechanism directly

import { loadConfig } from './src/core/loader.mjs';
import { dispatchToolCall } from './src/core/exec/dispatcher.mjs';

console.log('🧪 Testing tool calling mechanism...\n');

async function testToolCall() {
  try {
    const cfg = await loadConfig('./assistant.config.yaml');
    
    console.log('1. Testing notes_list on smarthome_notes:');
    const result1 = await dispatchToolCall({
      plugin: 'notes',
      instance: 'smarthome_notes', 
      op: 'notes_list',
      args: {}
    }, cfg);
    console.log('✅ Result:', JSON.stringify(result1, null, 2));
    
    console.log('\n2. Testing notes_list on global_notes:');
    const result2 = await dispatchToolCall({
      plugin: 'notes',
      instance: 'global_notes',
      op: 'notes_list', 
      args: {}
    }, cfg);
    console.log('✅ Result:', JSON.stringify(result2, null, 2));
    
    console.log('\n3. Testing invalid instance:');
    const result3 = await dispatchToolCall({
      plugin: 'notes',
      instance: 'invalid_notes',
      op: 'notes_list',
      args: {}
    }, cfg);
    console.log('❌ Result:', JSON.stringify(result3, null, 2));
    
  } catch (error) {
    console.error('❌ Error:', error);
  }
}

testToolCall();