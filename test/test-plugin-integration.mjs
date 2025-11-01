// test/test-plugin-integration.mjs
/**
 * Integration test for plugin system
 * Tests full flow: loader → registry → dispatcher
 */

import { loadAllPlugins } from '../src/core/plugins/loader.mjs';
import { setRegistry, getCapability } from '../src/core/plugins/registry.mjs';

console.log('🧪 Plugin Integration Test\n');

try {
  // Step 1: Load plugins
  console.log('1️⃣  Loading plugins...');
  const registry = await loadAllPlugins();
  setRegistry(registry);
  console.log(`   ✅ Loaded ${registry.byName.size} plugin(s), ${registry.byCapability.size} capability(ies)\n`);
  
  // Step 2: Verify echo plugin
  console.log('2️⃣  Verifying echo plugin...');
  const echoPlugin = registry.byName.get('echo');
  if (!echoPlugin) {
    throw new Error('Echo plugin not found');
  }
  console.log(`   ✅ Plugin: ${echoPlugin.manifest.name}@${echoPlugin.manifest.version}`);
  console.log(`   ✅ Risk: ${echoPlugin.manifest.riskLevel}`);
  console.log(`   ✅ Source: ${echoPlugin.source}\n`);
  
  // Step 3: Verify capabilities
  console.log('3️⃣  Verifying capabilities...');
  const sayDef = getCapability('echo.say');
  if (!sayDef) {
    throw new Error('Capability echo.say not found');
  }
  console.log(`   ✅ echo.say → ${sayDef.plugin}@${sayDef.version}`);
  
  const reverseDef = getCapability('echo.reverse');
  if (!reverseDef) {
    throw new Error('Capability echo.reverse not found');
  }
  console.log(`   ✅ echo.reverse → ${reverseDef.plugin}@${reverseDef.version}\n`);
  
  // Step 4: Test adapter factory
  console.log('4️⃣  Testing adapter factory...');
  const adapter = echoPlugin.module.createAdapter();
  if (!adapter || !adapter.ops) {
    throw new Error('Invalid adapter: missing ops');
  }
  console.log(`   ✅ Adapter created with ${Object.keys(adapter.ops).length} operation(s)\n`);
  
  // Step 5: Test operations
  console.log('5️⃣  Testing operations...');
  
  const sayResult = adapter.ops.say({ text: 'Hello Plugin System!' });
  if (!sayResult || sayResult.text !== 'Hello Plugin System!') {
    throw new Error('echo.say failed');
  }
  console.log(`   ✅ echo.say("Hello Plugin System!") → "${sayResult.text}"`);
  console.log(`      Timestamp: ${sayResult.timestamp}`);
  
  const reverseResult = adapter.ops.reverse({ text: 'Plugin' });
  if (!reverseResult || reverseResult.reversed !== 'nigulP') {
    throw new Error('echo.reverse failed');
  }
  console.log(`   ✅ echo.reverse("Plugin") → "${reverseResult.reversed}"\n`);
  
  // Summary
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('🎉 All integration tests passed!');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  
} catch (err) {
  console.error('\n❌ Integration test failed:', err.message);
  console.error(err.stack);
  process.exit(1);
}
