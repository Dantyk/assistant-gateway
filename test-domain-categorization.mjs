#!/usr/bin/env node
import { pickDomains } from './src/core/router/domain-router.mjs';
import { loadConfig } from './src/core/loader.mjs';

console.log('=== TEST DOMAIN KATEGORIZÁCIE ===');

const cfg = loadConfig();
const testCases = [
  'automatické vypnutie WiFi pre deti o 22:00',
  'zapni svetlo v obývačke na 75%', 
  'ukáž top domény za 3 dni',
  'aká je teplota v spálni doma',
  'zablokuj YouTube pre detské zariadenia',
  'večerná scéna v smart home systéme'
];

for (const query of testCases) {
  console.log(`\n📝 Input: "${query}"`);
  try {
    const domains = await pickDomains(query, cfg);
    console.log(`🎯 Detected domains: ${domains.join(', ')}`);
    
    // Ukáž reasoning
    const dr = cfg.domains_router;
    const text = query.toLowerCase();
    
    // Check keywords
    const smarthomeKeywords = ["svetlo","roleta","zásuvka","teplota","openhab","scéna"];
    const kidswebKeywords = ["router","sieť","kvóty","web","blokuj","deti","kids"];
    
    const smarthomeMatch = smarthomeKeywords.filter(k => text.includes(k));
    const kidswebMatch = kidswebKeywords.filter(k => text.includes(k));
    
    if (smarthomeMatch.length > 0) {
      console.log(`   SmartHome keywords: ${smarthomeMatch.join(', ')}`);
    }
    if (kidswebMatch.length > 0) {
      console.log(`   KidsWeb keywords: ${kidswebMatch.join(', ')}`);
    }
    
    if (smarthomeMatch.length === 0 && kidswebMatch.length === 0) {
      console.log('   No direct keywords → semantic matching used');
    }
    
  } catch (error) {
    console.log(`❌ Error: ${error.message}`);
  }
}

console.log('\n=== TEST DOKONČENÝ ===');