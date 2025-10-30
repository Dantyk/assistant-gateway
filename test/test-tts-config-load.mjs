// test/test-tts-config-load.mjs
// Test načítania TTS konfigurácie z externého súboru

import { loadConfig } from '../src/core/loader.mjs';

console.log('Testing TTS config loading from external file...\n');

try {
  const cfg = loadConfig();
  
  console.log('✅ Config loaded successfully\n');
  
  console.log('TTS config type:', typeof cfg.tts);
  console.log('TTS config content:', JSON.stringify(cfg.tts, null, 2));
  
  // Verify structure
  if (typeof cfg.tts === 'object' && cfg.tts !== null) {
    console.log('\n✅ TTS config is an object (loaded from file)');
    
    const required = ['ip_mode', 'mac_mode', 'ssml', 'replacements'];
    const missing = required.filter(k => !(k in cfg.tts));
    
    if (missing.length === 0) {
      console.log('✅ All required fields present:', required.join(', '));
      
      console.log('\nValues:');
      console.log('  ip_mode:', cfg.tts.ip_mode);
      console.log('  mac_mode:', cfg.tts.mac_mode);
      console.log('  ssml:', cfg.tts.ssml);
      console.log('  replacements:', Object.keys(cfg.tts.replacements || {}).length, 'custom rules');
      
      console.log('\n✅ TEST PASSED: TTS config loaded correctly from external file');
    } else {
      console.error('❌ Missing fields:', missing.join(', '));
      process.exit(1);
    }
  } else {
    console.error('❌ TTS config is not an object (should be loaded from config/tts.yaml)');
    console.error('   Current value:', cfg.tts);
    process.exit(1);
  }
  
} catch (err) {
  console.error('❌ Error loading config:', err.message);
  console.error(err.stack);
  process.exit(1);
}
