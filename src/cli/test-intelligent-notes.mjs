#!/usr/bin/env node
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { loadConfig } from '../core/loader.mjs';

// Test inteligentného notes systému
(async () => {
  console.log('=== TEST INTELIGENTNÉHO NOTES SYSTÉMU ===');
  
  try {
    const cfg = loadConfig();
    
    // Import notes adapteru
    const { handle } = await import('../plugins/notes-adapter.mjs');
    
    // Test global_notes inštancie
    const instancePath = path.resolve(process.cwd(), 'instances/notes/global_notes');
    const instanceConfig = YAML.parse(fs.readFileSync(path.join(instancePath, 'config.yaml'), 'utf8'));
    
    const ctx = {
      instancePath,
      instanceConfig,
    };
    
    console.log('\n--- Test 1: Automatická kategorizácia pri ukladaní ---');
    
    // Test uloženia s automatickou kategorizáciou
    const testNotes = [
      { key: 'user.preferences.theme', value: 'dark mode settings', expected_category: 'profile' },
      { key: 'system.config.backup', value: 'automatic backup configuration', expected_category: 'system' },
      { key: 'reminder.meeting', value: 'important team meeting tomorrow', expected_category: 'notes' }
    ];
    
    for (const note of testNotes) {
      console.log(`\nUkladám: ${note.key} = "${note.value}"`);
      
      const result = await handle({
        ...ctx,
        op: 'note_set',
        args: { key: note.key, value: note.value }
      });
      
      if (result.ok) {
        console.log(`✅ Uložené: ${result.key}`);
        if (result.auto_tags) {
          console.log(`📂 Automaticky kategorizované ako: ${result.auto_tags}`);
        } else {
          console.log('📂 Žiadna automatická kategorizácia');
        }
      } else {
        console.error(`❌ Chyba: ${result.error}`);
      }
    }
    
    console.log('\n--- Test 2: Inteligentné vyhľadávanie ---');
    
    const testQueries = [
      'nastavenia používateľa',
      'systémová konfigurácia', 
      'pripomienky a poznámky'
    ];
    
    for (const query of testQueries) {
      console.log(`\nVyhľadávam: "${query}"`);
      
      const result = await handle({
        ...ctx,
        op: 'notes_semantic_search',
        args: { query, top_k: 5 }
      });
      
      if (result.ok) {
        console.log(`📋 Nájdené ${result.items.length} výsledkov:`);
        console.log(`🎯 Kategórie: ${result.categories_found?.join(', ') || 'žiadne'}`);
        
        result.items.forEach(item => {
          console.log(`  • ${item.key} (${item.match_type}, relevance: ${item.relevance})`);
          console.log(`    Value: ${JSON.stringify(item.value).substring(0, 100)}...`);
          console.log(`    Tags: ${item.tags || 'žiadne'}`);
        });
      } else {
        console.error(`❌ Chyba vyhľadávania: ${result.error}`);
      }
    }
    
    console.log('\n--- Test 3: Základné semantic mapping ---');
    
    const result = await handle({
      ...ctx,
      op: 'semantic_map',
      args: { query: 'používateľské preferencie', top_k: 3 }
    });
    
    if (result.ok) {
      console.log('📍 Semantic mapping výsledky:');
      result.items.forEach(item => {
        console.log(`  • ${item.item} (score: ${item.score?.toFixed(3) || 'N/A'})`);
      });
    }
    
    console.log('\n=== TEST DOKONČENÝ ===');
    
  } catch (error) {
    console.error('Test zlyhal:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
})();