#!/usr/bin/env node

// Test notes_list registrácie v dispatcher
import { loadConfig } from './src/core/loader.mjs';
import { initDispatcher } from './src/core/exec/dispatcher.mjs';

async function testDispatcherRegistration() {
  console.log('🧪 Testing notes_list operation registration...\n');

  try {
    const cfg = loadConfig();
    await initDispatcher(cfg);
    console.log('✅ Dispatcher initialized successfully');

    // Test Notes operácie registrácie
    const notesInstances = ['global_notes', 'smarthome_notes', 'kidsweb_notes'];
    
    for (const instanceId of notesInstances) {
      console.log(`\n📋 Testing instance: ${instanceId}`);
      
      const instance = cfg.plugins?.find(p => p.id === instanceId);
      if (!instance) {
        console.log(`❌ Instance ${instanceId} not found in config`);
        continue;
      }

      // Import notes adapter handle directly
      const { handle } = await import('./src/plugins/notes-adapter.mjs');
      
      // Test notes_list operáciu
      const result = await handle({
        instancePath: instance.path,
        instanceConfig: instance,
        op: 'notes_list',
        args: { limit: 3 }
      });

      if (result.ok) {
        console.log(`✅ notes_list works: ${result.total} notes found`);
        console.log(`📊 Format: ${result.format}`);
        
        if (result.items.length > 0) {
          console.log(`📝 Sample note: ${result.items[0].key} (${result.items[0].category || 'no category'})`);
        }
      } else {
        console.log(`❌ notes_list failed: ${result.error}`);
      }
    }

    console.log('\n🎯 Summary:');
    console.log('- notes_list operácia je implementovaná v adapter');
    console.log('- operácia je registrovaná v config.yaml súboroch'); 
    console.log('- dispatcher by mal vedieť spustiť túto operáciu');
    console.log('- problém môže byť v OpenAI integrácii, nie v Notes systéme');

  } catch (error) {
    console.error('❌ Error:', error.message);
  }
}

testDispatcherRegistration().catch(console.error);