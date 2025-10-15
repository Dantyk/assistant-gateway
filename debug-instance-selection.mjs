#!/usr/bin/env node

// Debug which instance is selected for specific queries

import { loadConfig } from './src/core/loader.mjs';
import { pickInstancesForDomain } from './src/core/router/instance-router.mjs';

console.log('🔍 Testing which instances are selected for different queries...\n');

async function testInstanceSelection() {
  try {
    const cfg = await loadConfig('./assistant.config.yaml');
    const smartHomeDomain = cfg.domains.find(d => d.name === 'smarthome');
    
    const testInputs = [
      "poznámky z domény kidsweb",
      "všetky poznámky zo všetkých domén", 
      "zobraz všetky poznámky",
      "detailne vypísané všetky poznámky"
    ];
    
    console.log('📋 Smart home domain config:');
    console.log(`Plugins: ${JSON.stringify(smartHomeDomain.plugins)}`);
    console.log(`Default instance: ${smartHomeDomain.router?.default_instance}\n`);
    
    for (const input of testInputs) {
      console.log(`📝 Input: "${input}"`);
      const instances = await pickInstancesForDomain(smartHomeDomain, input);
      console.log(`✅ Selected instances: ${JSON.stringify(instances)}\n`);
    }
    
  } catch (error) {
    console.error('❌ Error:', error);
  }
}

testInstanceSelection();