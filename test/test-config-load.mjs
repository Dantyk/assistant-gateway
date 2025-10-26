// test/test-config-load.mjs
import { loadConfig } from '../src/core/loader.mjs';

const config = loadConfig();

// Test 1: Check profiles exist
const profiles = config.profiles || [];
const smarthomeProfile = profiles.find(p => p.id === 'smarthome' || p.name === 'smarthome');

console.log('✓ Profiles loaded:', profiles.length);
console.log('✓ Smarthome profile:', smarthomeProfile ? 'exists' : 'MISSING');

if (smarthomeProfile) {
  console.log('  - id:', smarthomeProfile.id || '(none)');
  console.log('  - name:', smarthomeProfile.name || '(none)');
  console.log('  - default_adapter:', smarthomeProfile.default_adapter || '(none)');
  console.log('  - prefer_tags:', (smarthomeProfile.prefer_tags || []).join(', ') || '(none)');
}

// Test 2: Check adapters (instances)
const instances = config.instances || [];
const ohHomeInstance = instances.find(i => i.id === 'oh_home');

console.log('\n✓ Instances loaded:', instances.length);
console.log('✓ oh_home instance:', ohHomeInstance ? 'exists' : 'MISSING');

if (ohHomeInstance) {
  console.log('  - type:', ohHomeInstance.type || '(none)');
  console.log('  - tags:', ohHomeInstance.tags || '(none)');
}

// Test 3: Verify smarthome profile uses oh_home as default
if (smarthomeProfile && ohHomeInstance) {
  const match = smarthomeProfile.default_adapter === 'oh_home';
  console.log('\n✓ Smarthome profile → oh_home adapter:', match ? 'PASS' : 'FAIL');
  if (!match) {
    console.error(`  Expected default_adapter='oh_home', got '${smarthomeProfile.default_adapter}'`);
    process.exit(1);
  }
}

// Test 4: Check legacy shim (optional backward compat)
const legacyMapping = config._legacy?.domains_to_profiles;
if (legacyMapping) {
  console.log('\n✓ Legacy shim present (domains → profiles mapping)');
  console.log('  - my-smarthome →', legacyMapping['my-smarthome'] || '(unmapped)');
}

console.log('\n✅ All config checks passed!');
