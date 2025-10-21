// Test kidsweb HTTP operácií
import 'dotenv/config';
import { loadConfig } from './src/core/loader.mjs';
import { initDispatcher, dispatchToolCall } from './src/core/exec/dispatcher.mjs';

const cfg = loadConfig();
await initDispatcher(cfg);

console.log('=== Test kidsweb HTTP operácií ===\n');

// Test 1: kids_report
console.log('1. Test kids_report (top 5 domén):');
try {
  const result = await dispatchToolCall({
    plugin: 'openwrt',
    instance: 'kidsweb',
    op: 'kids_report',
    args: { n: 5 }
  });
  console.log('✅ Result:', JSON.stringify(result, null, 2));
} catch (err) {
  console.error('❌ Error:', err.message);
}

console.log('\n2. Test kids_report_ip (pre konkrétnu IP):');
try {
  const result = await dispatchToolCall({
    plugin: 'openwrt',
    instance: 'kidsweb',
    op: 'kids_report_ip',
    args: { ip: '192.168.40.106' }
  });
  console.log('✅ Result:', JSON.stringify(result, null, 2));
} catch (err) {
  console.error('❌ Error:', err.message);
}

console.log('\n3. Test kids_set_limit (nastav 120 minút):');
try {
  const result = await dispatchToolCall({
    plugin: 'openwrt',
    instance: 'kidsweb',
    op: 'kids_set_limit',
    args: { ip: '192.168.40.106', minutes: 120 }
  });
  console.log('✅ Result:', JSON.stringify(result, null, 2));
} catch (err) {
  console.error('❌ Error:', err.message);
}

console.log('\n=== Test dokončený ===');
