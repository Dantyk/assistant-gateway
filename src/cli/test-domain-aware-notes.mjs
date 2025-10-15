#!/usr/bin/env node
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { loadConfig } from '../core/loader.mjs';

// Test domain-aware Notes systému
(async () => {
  console.log('=== TEST DOMAIN-AWARE NOTES SYSTÉMU ===');
  
  try {
    const globalConfig = loadConfig();
    
    // Import notes adapteru
    const { handle } = await import('../plugins/notes-adapter.mjs');
    
    // Test global_notes inštancie
    const instancePath = path.resolve(process.cwd(), 'instances/notes/global_notes');
    const instanceConfig = YAML.parse(fs.readFileSync(path.join(instancePath, 'config.yaml'), 'utf8'));
    
    const ctx = {
      instancePath,
      instanceConfig,
    };
    
    console.log('\n--- Test 1: Smart Note Set s Domain Routing ---');
    
    // Test smart uloženia s rôznymi typmi poznámok
    const testNotes = [
      { 
        key: 'lights.livingroom.brightness', 
        value: 'nastavenie jasu svetla v obývačke na 75%', 
        expected_domain: 'smarthome' 
      },
      { 
        key: 'network.quota.kids', 
        value: 'denná kvóta pre detské zariadenia 2GB', 
        expected_domain: 'kidsweb' 
      },
      { 
        key: 'general.shopping.list', 
        value: 'mlieko, chlieb, maslo, jogurt', 
        expected_domain: 'global' 
      },
      {
        key: 'openhab.scene.evening',
        value: 'večerná scéna - stmavenie svetiel a zatvorenie roliet',
        expected_domain: 'smarthome'
      }
    ];
    
    for (const note of testNotes) {
      console.log(`\n📝 Ukladám (smart): ${note.key} = "${note.value}"`);
      console.log(`   Očakávaná doména: ${note.expected_domain}`);
      
      const result = await handle({
        ...ctx,
        op: 'smart_note_set',
        args: { 
          key: note.key, 
          value: note.value, 
          global_config: globalConfig 
        }
      });
      
      if (result.ok) {
        if (result.stored) {
          console.log(`✅ Uložené v aktuálnej inštancii`);
          console.log(`🏷️  Domain tags: ${result.domain_tags}`);
          console.log(`🎯 Domain info: ${result.domain_info.domain} (confidence: ${result.domain_info.confidence.toFixed(3)})`);
        } else if (result.recommendation) {
          console.log(`💡 Odporúčanie: ${result.recommendation.message}`);
          console.log(`🎯 Suggested instances: ${result.recommendation.suggested_instances.join(', ')}`);
          console.log(`📊 Confidence: ${result.recommendation.confidence.toFixed(3)}`);
        }
      } else {
        console.error(`❌ Chyba: ${result.error}`);
      }
    }
    
    console.log('\n--- Test 2: Migrácia Poznámok do Správnych Domén ---');
    
    // Najprv pridáme niekoľko "nesprávne" umiestnených poznámok
    console.log('\n📦 Pridávam test poznámky do global_notes...');
    
    const migrateTestNotes = [
      { key: 'temperature.bedroom', value: 'teplota v spálni je 22°C' },
      { key: 'router.bandwidth', value: 'šírka pásma pre detské zariadenia' },
      { key: 'shopping.reminder', value: 'kúpiť nové baterky do diaľkového ovládania' }
    ];
    
    for (const note of migrateTestNotes) {
      await handle({
        ...ctx,
        op: 'note_set',
        args: { key: note.key, value: note.value }
      });
      console.log(`  • ${note.key} pridané`);
    }
    
    // Teraz testujme migráciu (dry run)
    console.log('\n🔍 Analyzujem potrebu migrácie (dry run)...');
    
    const migrationResult = await handle({
      ...ctx,
      op: 'migrate_notes_to_domain',
      args: { 
        global_config: globalConfig,
        dry_run: true,
        threshold: 0.6  // nižšie threshold pre test
      }
    });
    
    if (migrationResult.ok) {
      console.log(`📊 Migračná analýza:`);
      console.log(`   Celkom poznámok: ${migrationResult.total_notes}`);
      console.log(`   Navrhnuté migrácie: ${migrationResult.migrations_suggested}`);
      
      if (migrationResult.migrations.length > 0) {
        console.log(`\n🔄 Navrhnuté migrácie:`);
        migrationResult.migrations.forEach(m => {
          console.log(`  • ${m.key} → ${m.to_domain} (${m.confidence.toFixed(3)})`);
          console.log(`    Target instances: ${m.to_instances.join(', ')}`);
        });
      }
    } else {
      console.error(`❌ Migračná analýza zlyhal: ${migrationResult.error}`);
    }
    
    console.log('\n--- Test 3: Semantic Search naprieč Doménami ---');
    
    const searchQueries = [
      'svetlo a osvetlenie',
      'sieťové nastavenia',
      'nákupný zoznam'
    ];
    
    for (const query of searchQueries) {
      console.log(`\n🔍 Vyhľadávam: "${query}"`);
      
      const searchResult = await handle({
        ...ctx,
        op: 'notes_semantic_search',
        args: { query, top_k: 5 }
      });
      
      if (searchResult.ok) {
        console.log(`📋 Nájdené ${searchResult.items.length} výsledkov:`);
        
        searchResult.items.forEach(item => {
          console.log(`  • ${item.key} (${item.match_type})`);
          console.log(`    Tags: ${item.tags || 'žiadne'}`);
          console.log(`    Value: ${JSON.stringify(item.value).substring(0, 60)}...`);
        });
      } else {
        console.error(`❌ Vyhľadávanie zlyhal: ${searchResult.error}`);
      }
    }
    
    console.log('\n=== TEST DOKONČENÝ ===');
    
  } catch (error) {
    console.error('Test zlyhal:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
})();