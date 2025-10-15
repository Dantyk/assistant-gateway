#!/usr/bin/env node

// Debug domain routing

import { loadConfig } from './src/core/loader.mjs';
import { pickDomains } from './src/core/router/domain-router.mjs';

console.log('🔍 Testing domain routing...\n');

async function testDomainRouting() {
  try {
    const cfg = await loadConfig('./assistant.config.yaml');
    
    const testInputs = [
      "poznámky z domény kidsweb",
      "všetky poznámky zo všetkých domén", 
      "zobraz poznámky",
      "poznámky smart home",
      "kidsweb poznámky"
    ];
    
    for (const input of testInputs) {
      console.log(`📝 Input: "${input}"`);
      const domains = await pickDomains(input, cfg, 'test-user');
      console.log(`✅ Selected domains: ${JSON.stringify(domains)}\n`);
    }
    
  } catch (error) {
    console.error('❌ Error:', error);
  }
}

testDomainRouting();