#!/usr/bin/env node
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { loadConfig } from '../core/loader.mjs';

// Quick test migrácie s nižším threshold
(async () => {
  console.log('=== QUICK TEST MIGRÁCIE ===');
  
  const globalConfig = loadConfig();
  const { handle } = await import('../plugins/notes-adapter.mjs');
  
  const instancePath = path.resolve(process.cwd(), 'instances/notes/global_notes');
  const instanceConfig = YAML.parse(fs.readFileSync(path.join(instancePath, 'config.yaml'), 'utf8'));
  
  const ctx = { instancePath, instanceConfig };
  
  // Test s veľmi nízkym threshold
  console.log('🔍 Migračná analýza s threshold 0.3...');
  
  const result = await handle({
    ...ctx,
    op: 'migrate_notes_to_domain',
    args: { 
      global_config: globalConfig,
      dry_run: true,
      threshold: 0.3  
    }
  });
  
  if (result.ok) {
    console.log(`📊 Výsledky:`);
    console.log(`   Celkom poznámok: ${result.total_notes}`);
    console.log(`   Navrhnuté migrácie: ${result.migrations_suggested}`);
    
    if (result.migrations.length > 0) {
      console.log(`\n🔄 Detailné migrácie:`);
      result.migrations.forEach(m => {
        console.log(`\n• Key: ${m.key}`);
        console.log(`  Value: ${JSON.stringify(m.value)}`);
        console.log(`  Current tags: ${m.tags || 'žiadne'}`);
        console.log(`  From: ${m.from_instance}`);
        console.log(`  To domain: ${m.to_domain}`);
        console.log(`  To instances: ${m.to_instances.join(', ')}`);
        console.log(`  Confidence: ${m.confidence.toFixed(3)}`);
      });
    } else {
      console.log('\n🤷 Žiadne migrácie navrhnuté ani s nízkym threshold');
    }
  }
})();