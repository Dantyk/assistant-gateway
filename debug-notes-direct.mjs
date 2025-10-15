#!/usr/bin/env node

// Test notes adapter directly without OpenHAB dependency

import { handle } from './src/plugins/notes-adapter.mjs';
import fs from 'node:fs';
import YAML from 'yaml';

console.log('🧪 Testing Notes Adapter directly...\n');

async function testNotesAdapter() {
  try {
    // Load notes instance config directly
    const configPath = './instances/notes/smarthome_notes/config.yaml';
    const configYaml = fs.readFileSync(configPath, 'utf8');
    const config = YAML.parse(configYaml);
    
    console.log('📋 Config loaded:', JSON.stringify(config, null, 2));
    
    console.log('\n🔧 Testing notes_list operation...');
    const ctx = {
      instanceId: 'smarthome_notes',
      instancePath: './instances/notes/smarthome_notes',
      instanceConfig: config,
      op: 'notes_list',
      args: {},
      globalCfg: null
    };
    const result = await handle(ctx);
    
    console.log('✅ Result:', JSON.stringify(result, null, 2));
    
  } catch (error) {
    console.error('❌ Error:', error);
  }
}

testNotesAdapter();