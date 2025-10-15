#!/usr/bin/env node

// Debug system prompt and tool definitions

import { loadConfig } from './src/core/loader.mjs';
import { initDispatcher } from './src/core/exec/dispatcher.mjs';
import { buildPromptForDomain } from './src/core/prompt/prompt-builder.mjs';
import { pickInstancesForDomain } from './src/core/router/instance-router.mjs';

console.log('🔧 Debugging system prompt and tools...\n');

async function debugPromptAndTools() {
  try {
    const cfg = await loadConfig('./assistant.config.yaml');
    await initDispatcher(cfg);
    
    // Test smarthome domain
    const smarthomeDomain = cfg.domains.find(d => d.name === 'smarthome');
    console.log('📋 Smarthome domain found:', !!smarthomeDomain);
    
    // Test instance routing for notes query
    const testQuery = "zobraz všetky poznámky";
    const instances = await pickInstancesForDomain(smarthomeDomain, testQuery);
    console.log(`🎯 Instance routing for "${testQuery}":`, instances);
    
    // Build system prompt
    const systemPrompt = buildPromptForDomain(cfg, 'smarthome', instances);
    console.log('\n📄 System prompt (first 500 chars):');
    console.log(systemPrompt.substring(0, 500) + '...');
    
    // Check if notes_list is mentioned
    const hasNotesList = systemPrompt.includes('notes_list');
    console.log('\n🔍 System prompt contains "notes_list":', hasNotesList);
    
    if (hasNotesList) {
      const notesListMatches = systemPrompt.match(/notes_list[^\n]*/g);
      console.log('📝 Notes_list mentions:');
      notesListMatches?.forEach((match, i) => {
        console.log(`  ${i + 1}. ${match}`);
      });
    }
    
    // Check tool definitions
    console.log('\n🛠️ Tool definitions would be:');
    console.log(`[{
  type: 'function',
  function: {
    name: 'call_tool',
    description: 'Zavolaj backend nástroj: { plugin, instance, op, args }...'
  }
}]`);
    
    console.log('\n🎯 Expected tool call for notes:');
    console.log(`{
  plugin: 'notes',
  instance: '${instances[0] || 'smarthome_notes'}', 
  op: 'notes_list',
  args: {}
}`);
    
  } catch (error) {
    console.error('❌ Error:', error);
  }
}

debugPromptAndTools();