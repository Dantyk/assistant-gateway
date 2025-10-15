#!/usr/bin/env node

// Simulácia používateľských promptov pre zobrazenie poznámok
import { loadConfig } from './src/core/loader.mjs';

async function simulateUserPrompts() {
  console.log('🎭 Simulating user prompts for notes_list...\n');

  const { handle } = await import('./src/plugins/notes-adapter.mjs');
  const cfg = loadConfig();

  // Simulované používateľské dotazy
  const userPrompts = [
    {
      prompt: "Zobraz všetky uložené poznámky",
      translation: "Show all saved notes",
      operation: { op: 'notes_list', args: {} },
      instance: 'global_notes'
    },
    {
      prompt: "Ukáž posledných 5 poznámok",
      translation: "Show last 5 notes", 
      operation: { op: 'notes_list', args: { limit: 5 } },
      instance: 'global_notes'
    },
    {
      prompt: "Zoznam poznámok kategórie smarthome",
      translation: "List notes from smarthome category",
      operation: { op: 'notes_list', args: { category: 'smarthome' } },
      instance: 'global_notes'
    },
    {
      prompt: "Detailný výpis automatizačných poznámok",
      translation: "Detailed list of automation notes",
      operation: { op: 'notes_list', args: { category: 'automation', format: 'detailed', limit: 10 } },
      instance: 'smarthome_notes'
    },
    {
      prompt: "Všetky poznámky o deťoch a sieťových pravidlách",
      translation: "All notes about kids and network rules",
      operation: { op: 'notes_list', args: { category: 'kidsweb' } },
      instance: 'kidsweb_notes'
    }
  ];

  for (const userQuery of userPrompts) {
    console.log(`👤 User prompt: "${userQuery.prompt}"`);
    console.log(`🔤 Translation: "${userQuery.translation}"`);
    console.log(`⚙️  Operation: notes_list(${JSON.stringify(userQuery.operation.args)})`);
    console.log(`🏠 Target instance: ${userQuery.instance}`);
    
    try {
      // Nájdi plugin inštanciu
      const pluginInstance = cfg.plugins?.find(p => p.id === userQuery.instance);
      
      if (!pluginInstance) {
        console.log(`❌ Plugin instance not found`);
        continue;
      }

      // Spusti operáciu
      const result = await handle({
        instancePath: pluginInstance.path,
        instanceConfig: pluginInstance,
        ...userQuery.operation
      });

      if (result.ok) {
        console.log(`✅ Assistant response: "Našiel som ${result.total} poznámok"`);
        
        if (result.total > 0) {
          console.log('📋 Preview:');
          result.items.slice(0, 2).forEach((note, idx) => {
            if (result.format === 'detailed') {
              console.log(`   ${idx + 1}. "${note.key}"`);
              console.log(`      ${JSON.stringify(note.value)}`);
            } else {
              console.log(`   ${idx + 1}. ${note.key} (${note.category})`);
              console.log(`      "${note.preview}"`);
            }
          });
          
          if (result.total > 2) {
            console.log(`      ... a ďalších ${result.total - 2} poznámok`);
          }
        }
      } else {
        console.log(`❌ Assistant error: ${result.error}`);
      }
      
    } catch (error) {
      console.log(`❌ System error: ${error.message}`);
    }
    
    console.log(`${'═'.repeat(60)}\n`);
  }

  console.log('🎯 Summary: Users can now request note listings directly from prompts!');
  console.log('💡 The assistant can respond with organized, categorized note lists.');
}

simulateUserPrompts().catch(console.error);