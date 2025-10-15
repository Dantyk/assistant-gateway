#!/usr/bin/env node
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { loadConfig } from '../core/loader.mjs';

// Test multi-domain storage s rôznymi kategorizáciami
(async () => {
  console.log('=== TEST MULTI-DOMAIN STORAGE ===');
  
  try {
    const globalConfig = loadConfig();
    const { handle } = await import('../plugins/notes-adapter.mjs');
    
    // Test poznámky s prekryvom domén
    const crossDomainNotes = [
      {
        key: 'automation.wifi_schedule',
        value: 'Automatické vypnutie WiFi pre detské zariadenia o 22:00',
        domains: ['smarthome', 'kidsweb'],
        expected_categories: {
          smarthome: 'automation.schedule',
          kidsweb: 'access.restrictions'
        }
      },
      {
        key: 'security.camera_kids_room', 
        value: 'Bezpečnostná kamera v detskej izbe s detekciou pohybu',
        domains: ['smarthome', 'kidsweb'],
        expected_categories: {
          smarthome: 'security.devices',
          kidsweb: 'monitoring.safety'
        }
      },
      {
        key: 'network.bandwidth_control',
        value: 'Obmedzenie šírky pásma pre streaming služby počas online vyučovania',
        domains: ['kidsweb', 'smarthome'],
        expected_categories: {
          kidsweb: 'network.qos',
          smarthome: 'network.automation'
        }
      }
    ];
    
    console.log('\n--- Simulácia multi-domain storage ---');
    
    for (const note of crossDomainNotes) {
      console.log(`\n📝 Poznámka: ${note.key}`);
      console.log(`💬 Obsah: ${note.value}`);
      console.log(`🎯 Cieľové domény: ${note.domains.join(', ')}`);
      
      // Simulujeme uloženie do každej domény s domain-specific kategorizáciou
      for (const domain of note.domains) {
        const notesInstance = domain === 'smarthome' ? 'smarthome_notes' : 
                            domain === 'kidsweb' ? 'kidsweb_notes' : 'global_notes';
        
        const instancePath = path.resolve(process.cwd(), `instances/notes/${notesInstance}`);
        const instanceConfig = YAML.parse(fs.readFileSync(path.join(instancePath, 'config.yaml'), 'utf8'));
        
        console.log(`\n  🏠 Ukladám do ${domain} domain (${notesInstance}):`);
        
        // Test semantic mapping pre túto konkrétnu doménu
        const semanticResult = await handle({
          instancePath,
          instanceConfig,
          op: 'semantic_map',
          args: { 
            query: `${note.key} ${note.value}`, 
            top_k: 3 
          }
        });
        
        if (semanticResult.ok) {
          console.log(`    📊 Semantic mapping výsledky pre ${domain}:`);
          semanticResult.items.forEach((item, i) => {
            console.log(`      ${i+1}. ${item.item} (score: ${item.score?.toFixed(3) || 'N/A'})`);
          });
          
          // Najlepší match je domain-specific kategória
          const bestCategory = semanticResult.items[0];
          const expectedCategory = note.expected_categories[domain];
          
          console.log(`    🎯 Očakávaná kategória: ${expectedCategory}`);
          console.log(`    🔍 Detekovaná kategória: ${bestCategory?.item || 'žiadna'}`);
          
          if (bestCategory?.item.startsWith(expectedCategory?.split('.')[0])) {
            console.log(`    ✅ Správna domain-specific kategorizácia`);
          } else {
            console.log(`    ⚠️  Kategorizácia by sa mohla vylepšiť`);
          }
        }
        
        // Simulácia uloženia s domain-specific tagom
        const domainSpecificTag = semanticResult.items?.[0]?.item?.split('.')[0] || domain;
        
        const storeResult = await handle({
          instancePath,
          instanceConfig,
          op: 'note_set',
          args: { 
            key: note.key,
            value: note.value,
            tags: `${domain},${domainSpecificTag}`
          }
        });
        
        if (storeResult.ok) {
          console.log(`    💾 Uložené s tagmi: ${domain},${domainSpecificTag}`);
        }
      }
    }
    
    console.log('\n--- Test domain-specific vyhľadávania ---');
    
    const searchQueries = [
      { query: 'automatizácia časový harmonogram', expected_domain: 'smarthome' },
      { query: 'rodičovská kontrola prístup', expected_domain: 'kidsweb' },
      { query: 'bezpečnosť monitoring deti', expected_domain: 'both' }
    ];
    
    for (const search of searchQueries) {
      console.log(`\n🔍 Vyhľadávanie: "${search.query}"`);
      console.log(`🎯 Očakávaná relevantnosť: ${search.expected_domain}`);
      
      // Test v smarthome_notes
      const smarthomePath = path.resolve(process.cwd(), 'instances/notes/smarthome_notes');
      const smarthomeConfig = YAML.parse(fs.readFileSync(path.join(smarthomePath, 'config.yaml'), 'utf8'));
      
      const smarthomeResults = await handle({
        instancePath: smarthomePath,
        instanceConfig: smarthomeConfig,
        op: 'notes_semantic_search',
        args: { query: search.query, top_k: 3 }
      });
      
      // Test v kidsweb_notes  
      const kidswebPath = path.resolve(process.cwd(), 'instances/notes/kidsweb_notes');
      const kidswebConfig = YAML.parse(fs.readFileSync(path.join(kidswebPath, 'config.yaml'), 'utf8'));
      
      const kidswebResults = await handle({
        instancePath: kidswebPath,
        instanceConfig: kidswebConfig,
        op: 'notes_semantic_search',
        args: { query: search.query, top_k: 3 }
      });
      
      console.log(`\n  📊 SmartHome výsledky: ${smarthomeResults.ok ? smarthomeResults.items.length : 'ERROR'}`);
      if (smarthomeResults.ok && smarthomeResults.items.length > 0) {
        smarthomeResults.items.forEach(item => {
          console.log(`    • ${item.key} (${item.match_type}) - tags: ${item.tags}`);
        });
      }
      
      console.log(`  📊 KidsWeb výsledky: ${kidswebResults.ok ? kidswebResults.items.length : 'ERROR'}`);
      if (kidswebResults.ok && kidswebResults.items.length > 0) {
        kidswebResults.items.forEach(item => {
          console.log(`    • ${item.key} (${item.match_type}) - tags: ${item.tags}`);
        });
      }
    }
    
    console.log('\n=== TEST DOKONČENÝ ===');
    
  } catch (error) {
    console.error('Test zlyhal:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
})();