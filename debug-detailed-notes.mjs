#!/usr/bin/env node

// Detailed analysis of all notes instances

import { handle } from './src/plugins/notes-adapter.mjs';
import fs from 'node:fs';
import YAML from 'yaml';

console.log('🔍 Detailed analysis of all notes instances...\n');

async function analyzeNotesInstance(instanceName, instancePath) {
  try {
    console.log(`📋 === ${instanceName} ===`);
    
    const configPath = `${instancePath}/config.yaml`;
    const configYaml = fs.readFileSync(configPath, 'utf8');
    const config = YAML.parse(configYaml);
    
    console.log(`📂 Path: ${instancePath}`);
    console.log(`💾 Database: ${config.connection?.dsn || 'N/A'}`);
    
    // Get detailed dump
    const ctx = {
      instanceId: instanceName,
      instancePath: instancePath,
      instanceConfig: config,
      op: 'notes_dump',
      args: {},
      globalCfg: null
    };
    
    const result = await handle(ctx);
    
    if (result.ok && result.items) {
      console.log(`📊 Total notes: ${result.items.length}`);
      
      for (const note of result.items) {
        const preview = note.value ? 
          (note.value.length > 50 ? note.value.substring(0, 50) + '...' : note.value) :
          'No value';
        console.log(`  • ${note.key}`);
        console.log(`    Value: ${preview}`);
        console.log(`    Tags: ${note.tags || 'N/A'}`);
        console.log(`    Updated: ${new Date(note.updated_at * 1000).toLocaleString()}`);
        console.log('');
      }
    } else {
      console.log('❌ Failed to get notes dump:', result.error || 'Unknown error');
    }
    
    console.log(''); // separator
    
  } catch (error) {
    console.error(`❌ Error analyzing ${instanceName}:`, error);
  }
}

async function analyzeAll() {
  await analyzeNotesInstance('global_notes', './instances/notes/global_notes');
  await analyzeNotesInstance('smarthome_notes', './instances/notes/smarthome_notes');  
  await analyzeNotesInstance('kidsweb_notes', './instances/notes/kidsweb_notes');
}

analyzeAll();