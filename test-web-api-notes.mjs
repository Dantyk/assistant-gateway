#!/usr/bin/env node

// Test web API pre notes_list funkcionalitu
import { loadConfig } from './src/core/loader.mjs';
import { initDispatcher, dispatchToolCall } from './src/core/exec/dispatcher.mjs';
import { pickDomains } from './src/core/router/domain-router.mjs';

async function testWebApiNotesList() {
  console.log('🌐 Testing Web API notes_list functionality...\n');

  const cfg = loadConfig();
  
  // Inicializuj dispatcher (registruj plugin inštancie)
  await initDispatcher(cfg);

  // Test scenarios simulujúce web UI požiadavky
  const testScenarios = [
    {
      userInput: "vypis poznamky z domeny smarthome",
      expectedDomains: ["smarthome"],
      expectedOperation: "notes_list"
    },
    {
      userInput: "zobraz všetky poznámky",
      expectedDomains: ["smarthome", "kidsweb"],
      expectedOperation: "notes_list"
    },
    {
      userInput: "ukáž poznámky kategórie automation",
      expectedDomains: ["smarthome"],
      expectedOperation: "notes_list"
    }
  ];

  for (const scenario of testScenarios) {
    console.log(`👤 User input: "${scenario.userInput}"`);
    
    // 1. Domain routing
    const domains = await pickDomains(scenario.userInput, cfg);
    console.log(`🎯 Detected domains: [${domains.join(', ')}]`);
    
    // 2. Pre každú doménu, nájdi Notes inštancie
    for (const domainName of domains) {
      const domain = cfg.domains?.find(d => d.name === domainName);
      if (!domain) continue;
      
      const notesInstances = domain.knowledge?.notes_instances || [];
      console.log(`📋 ${domainName} notes instances: [${notesInstances.join(', ')}]`);
      
      // 3. Test notes_list operácie
      for (const instanceId of notesInstances) {
        try {
          console.log(`   🔧 Testing notes_list on ${instanceId}...`);
          
          // Simuluj tool call
          const result = await dispatchToolCall({
            plugin: 'notes',
            instance: instanceId,
            op: 'notes_list',
            args: { limit: 5 }
          }, cfg);
          
          if (result.ok) {
            console.log(`   ✅ Success: Found ${result.total} notes`);
            
            // Zobraz prvé 2 poznámky ako ukázku
            const preview = result.items.slice(0, 2);
            preview.forEach((note, idx) => {
              console.log(`      ${idx + 1}. ${note.key} (${note.category})`);
              console.log(`         "${note.preview}"`);
            });
          } else {
            console.log(`   ❌ Error: ${result.error}`);
          }
          
        } catch (error) {
          console.log(`   ❌ Exception: ${error.message}`);
        }
      }
    }
    
    console.log(`${'═'.repeat(60)}\n`);
  }

  console.log('🎯 Summary: Web API should now support notes_list operations!');
  console.log('💡 Users can request note listings through the web interface.');
}

testWebApiNotesList().catch(console.error);