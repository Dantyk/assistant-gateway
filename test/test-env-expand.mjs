// Test ENV expansion in instance config
import 'dotenv/config';
import { loadConfig } from './src/core/loader.mjs';
import { initDispatcher } from './src/core/exec/dispatcher.mjs';

const cfg = loadConfig();
await initDispatcher(cfg);

console.log('ENV test:');
console.log('process.env.OPENWRT_HOST =', process.env.OPENWRT_HOST);

// Test importing dispatcher registry
const { dispatchToolCall } = await import('./src/core/exec/dispatcher.mjs');

try {
  const result = await dispatchToolCall({
    plugin: 'openwrt',
    instance: 'kidsweb',
    op: 'net_list',
    args: {}
  });
  console.log('Result:', JSON.stringify(result, null, 2));
} catch (err) {
  console.error('Error:', err.message);
  console.error(err.stack);
}
