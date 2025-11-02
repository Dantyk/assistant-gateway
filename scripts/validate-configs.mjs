#!/usr/bin/env node
// @ts-check
/**
 * Validate all configuration files (assistant.yaml, security.yaml, runtime.yaml)
 */

import { loadAllConfigs } from '../src/core/config/load-all.mjs';
import { validateAllConfigs } from '../src/core/config/validator.mjs';

console.log('🔍 Validating configuration files...\n');

try {
  // Load all configs
  const cfg = loadAllConfigs('./config');
  
  // Report loaded sources
  console.log('📁 Configuration sources:');
  // @ts-ignore - __sources is added by loadAllConfigs
  console.log(`  ${cfg.__sources.assistant ? '✅' : '❌'} assistant.yaml`);
  // @ts-ignore - __sources is added by loadAllConfigs
  console.log(`  ${cfg.__sources.security ? '✅' : '⚠️ '} security.yaml ${!cfg.__sources.security ? '(using legacy mode)' : ''}`);
  // @ts-ignore - __sources is added by loadAllConfigs
  console.log(`  ${cfg.__sources.runtime ? '✅' : '⚠️ '} runtime.yaml ${!cfg.__sources.runtime ? '(using legacy mode)' : ''}`);
  console.log();
  
  // Validate all configs
  // @ts-ignore - __sources is added by loadAllConfigs
  const result = validateAllConfigs({
    assistant: cfg,
    // @ts-ignore - __sources is added by loadAllConfigs
    security: cfg.__sources.security ? cfg : undefined,
    // @ts-ignore - __sources is added by loadAllConfigs
    runtime: cfg.__sources.runtime ? cfg : undefined
  });
  
  if (!result.valid) {
    console.error(`❌ Validation failed in ${result.source}:`);
    console.error(JSON.stringify(result.errors, null, 2));
    process.exit(1);
  }
  
  console.log('✅ All configurations are valid!\n');
  process.exit(0);
} catch (err) {
  const error = /** @type {Error} */ (err);
  console.error('❌ Error loading configuration:', error.message);
  process.exit(1);
}
