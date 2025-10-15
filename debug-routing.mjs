// Test instance router priamo
import { pickInstancesForDomain } from './src/core/router/instance-router.mjs';
import { loadConfig } from './src/core/loader.mjs';

const cfg = await loadConfig('./assistant.config.yaml');
const smarthomeDomain = cfg.domains.find(d => d.name === 'smarthome');

console.log('🔍 Testing instance routing for smarthome domain...');
console.log('Router config:', JSON.stringify(smarthomeDomain.router, null, 2));

const testInputs = [
  "zobraz všetky poznámky",
  "poznámky smart home",
  "notes list všetky",
  "svetlo v obývačke"
];

for (const input of testInputs) {
  console.log(`\n📝 Input: "${input}"`);
  try {
    const instances = await pickInstancesForDomain(smarthomeDomain, input);
    console.log(`✅ Selected instances:`, instances);
  } catch (error) {
    console.error(`❌ Error:`, error.message);
  }
}