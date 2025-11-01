// test/test-plugin-loader.mjs
import { loadAllPlugins } from '../src/core/plugins/loader.mjs';
import { setRegistry, getCapability, listCapabilities } from '../src/core/plugins/registry.mjs';

console.log('🔌 Testing plugin loader...\n');

try {
  // Load plugins
  const registry = await loadAllPlugins();
  setRegistry(registry);
  
  // Summary
  console.log(`\n✅ Loaded ${registry.byName.size} plugins:`);
  for (const [name, meta] of registry.byName) {
    console.log(`   - ${name}@${meta.manifest.version} (${meta.source}, risk: ${meta.manifest.riskLevel})`);
  }
  
  console.log(`\n✅ Registered ${registry.byCapability.size} capabilities:`);
  for (const cap of listCapabilities()) {
    const def = getCapability(cap);
    console.log(`   - ${cap} → ${def.plugin}@${def.version}`);
  }
  
  console.log('\n🎉 All tests passed!');
  
} catch (err) {
  console.error('\n❌ Test failed:', err.message);
  console.error(err.stack);
  process.exit(1);
}
