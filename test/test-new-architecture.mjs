#!/usr/bin/env node

/**
 * Test novej architektúry:
 * - Doména = konverzačná téma spájajúca inštancie
 * - my-smarthome: oh_home + oh_cabin (2x openhab)
 * - my-intranet: kidsweb + standardweb (2x openwrt)
 */

import { loadConfig } from './src/core/loader.mjs';
import { initDispatcher, dispatchToolCall } from './src/core/exec/dispatcher.mjs';

console.log('🧪 TEST NOVEJ ARCHITEKTÚRY\n');
console.log('='.repeat(60));

async function runTests() {
  try {
    const cfg = await loadConfig('./assistant.config.yaml');
    await initDispatcher(cfg);
    
    // Test 1: Konfigurácia domén
    console.log('\n📋 TEST 1: Konfigurácia domén');
    console.log('-'.repeat(60));
    
    const domains = cfg.domains || [];
    const expectedDomains = [
      { name: 'my-smarthome', instances: ['oh_home', 'oh_cabin'] },
      { name: 'my-intranet', instances: ['kidsweb', 'standardweb'] }
    ];
    
    console.log(`✅ Configured domains: ${domains.length}`);
    for (const expected of expectedDomains) {
      const domain = domains.find(d => d.name === expected.name);
      if (domain) {
        console.log(`   ✅ ${expected.name}`);
        console.log(`      Inštancie: ${domain.plugins?.join(', ') || 'none'}`);
        console.log(`      Očakávané: ${expected.instances.join(', ')}`);
        
        const match = expected.instances.every(i => domain.plugins?.includes(i));
        if (!match) {
          console.log(`      ⚠️  UPOZORNENIE: Nesedia očakávané inštancie!`);
        }
      } else {
        console.log(`   ❌ ${expected.name} - CHÝBA!`);
      }
    }
    
    // Test 2: Global Notes
    console.log('\n📋 TEST 2: Global Notes Access');
    console.log('-'.repeat(60));
    
    const globalNotesTest = await dispatchToolCall({
      plugin: 'notes',
      instance: 'global_notes',
      op: 'notes_list',
      args: { limit: 3 }
    }, cfg);
    
    if (globalNotesTest.ok) {
      console.log(`✅ Global notes: ${globalNotesTest.total} total records`);
      console.log('   Sample notes:');
      globalNotesTest.items?.forEach(item => {
        console.log(`   • ${item.key} (${item.category})`);
      });
    } else {
      console.log(`❌ Global notes ERROR: ${globalNotesTest.error}`);
    }
    
    // Test 3: Plugin inštancie
    console.log('\n🔌 TEST 3: Plugin Inštancie');
    console.log('-'.repeat(60));
    
    const plugins = cfg.plugins || [];
    const expectedPlugins = [
      { id: 'oh_home', type: 'openhab' },
      { id: 'oh_cabin', type: 'openhab' },
      { id: 'kidsweb', type: 'openwrt' },
      { id: 'standardweb', type: 'openwrt' },
      { id: 'global_notes', type: 'notes' }
    ];
    
    console.log(`✅ Configured plugins: ${plugins.length}`);
    for (const expected of expectedPlugins) {
      const plugin = plugins.find(p => p.id === expected.id);
      if (plugin) {
        const typeMatch = plugin.type === expected.type;
        const status = typeMatch ? '✅' : '❌';
        console.log(`   ${status} ${expected.id} (${plugin.type})`);
      } else {
        console.log(`   ❌ ${expected.id} - CHÝBA!`);
      }
    }
    
    // Summary
    console.log('\n' + '='.repeat(60));
    console.log('✅ NOVÁ ARCHITEKTÚRA');
    console.log('   • Doména = konverzačná téma (my-smarthome, my-intranet)');
    console.log('   • Inštancia = konkrétna konfigurácia pluginu');
    console.log('   • Plugin = technológia/komunikačný adaptér');
    console.log('   • my-smarthome: oh_home + oh_cabin (openhab)');
    console.log('   • my-intranet: kidsweb + standardweb (openwrt)');
    console.log('   • global_notes: systémová služba pre všetky domény');
    console.log('='.repeat(60) + '\n');
    
  } catch (error) {
    console.error('❌ Test failed:', error);
    process.exit(1);
  }
}

runTests();
