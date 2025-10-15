#!/usr/bin/env node

// Debug server configuration and instances loading

import { loadConfig } from './src/core/loader.mjs';

console.log('🔧 Debugging server config...\n');

try {
  const cfg = await loadConfig('./assistant.config.yaml');
  
  console.log('📋 Domains found:');
  for (const domain of cfg.domains || []) {
    console.log(`  - ${domain.name}: enabled=${domain.enabled !== false}`);
    console.log(`    plugins: ${JSON.stringify(domain.plugins || [])}`);
    if (domain.router?.rules) {
      console.log(`    routing rules: ${domain.router.rules.length} rules`);
      for (const rule of domain.router.rules) {
        if (rule.if_any_keywords) {
          console.log(`      - keywords: ${JSON.stringify(rule.if_any_keywords)} → ${rule.instance}`);
        }
      }
    }
    console.log();
  }
  
  console.log('🔌 Plugin instances found:');
  for (const inst of cfg.instances || []) {
    console.log(`  - ${inst.id}: plugin=${inst.plugin}, enabled=${inst.enabled !== false}`);
    console.log(`    path: ${inst.path || 'N/A'}`);
  }
  
} catch (error) {
  console.error('❌ Error loading config:', error);
}