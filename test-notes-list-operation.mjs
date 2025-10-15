#!/usr/bin/env node

// Test notes_list operácie z promptu
import { loadConfig } from './src/core/loader.mjs';

async function testNotesListOperation() {
  console.log('🧪 Testing notes_list operation from user prompts...\n');

  const cfg = loadConfig();
  
  // Import notes adapter handle
  const { handle } = await import('./src/plugins/notes-adapter.mjs');
  
  // Test rôzne notes_list operácie
  const testCases = [
    {
      name: "Basic notes list",
      instance: "global_notes",
      args: {}
    },
    {
      name: "Limited to 5 notes",
      instance: "global_notes", 
      args: { limit: 5 }
    },
    {
      name: "Filter by domain category",
      instance: "global_notes",
      args: { category: "smarthome" }
    },
    {
      name: "Detailed format",
      instance: "global_notes",
      args: { format: "detailed", limit: 3 }
    },
    {
      name: "SmartHome specific notes",
      instance: "smarthome_notes",
      args: { limit: 10 }
    },
    {
      name: "KidsWeb specific notes",
      instance: "kidsweb_notes", 
      args: { limit: 10 }
    }
  ];

  for (const test of testCases) {
    console.log(`📝 Test: ${test.name}`);
    console.log(`🏠 Instance: ${test.instance}`);
    console.log(`⚙️  Args: ${JSON.stringify(test.args)}`);
    
    try {
      // Nájdi plugin inštanciu
      const pluginInstance = cfg.plugins?.find(p => p.id === test.instance);
      
      if (!pluginInstance) {
        console.log(`❌ Plugin instance ${test.instance} not found`);
        continue;
      }

      // Spusti notes_list operáciu
      const result = await handle({
        instancePath: pluginInstance.path,
        instanceConfig: pluginInstance,
        op: 'notes_list',
        args: test.args
      });

      if (result.ok) {
        console.log(`✅ Success: Found ${result.total} notes`);
        console.log(`📊 Format: ${result.format}`);
        
        // Zobraz prvé 3 poznámky ako ukázku
        const displayNotes = result.items.slice(0, 3);
        displayNotes.forEach((note, idx) => {
          if (result.format === 'detailed') {
            console.log(`   ${idx + 1}. ${note.key}`);
            console.log(`      Content: ${JSON.stringify(note.value)}`);
            console.log(`      Tags: ${note.tags || 'none'}`);
            console.log(`      Updated: ${new Date(note.updated_at * 1000).toLocaleString('sk-SK')}`);
          } else {
            console.log(`   ${idx + 1}. ${note.key} (${note.category})`);
            console.log(`      Preview: ${note.preview}`);
            console.log(`      Updated: ${note.updated}`);
          }
        });
        
        if (result.total > 3) {
          console.log(`      ... and ${result.total - 3} more notes`);
        }
      } else {
        console.log(`❌ Error: ${result.error}`);
      }
      
    } catch (error) {
      console.log(`❌ Exception: ${error.message}`);
    }
    
    console.log(`${'─'.repeat(50)}\n`);
  }

  console.log('🎉 notes_list operation test completed!');
}

testNotesListOperation().catch(console.error);