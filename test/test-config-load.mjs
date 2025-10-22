// test/test-config-load.mjs
import { loadConfig } from '../src/core/loader.mjs';

const config = loadConfig();
const smarthome = config.domains.find(d => d.name === 'my-smarthome');

console.log('my-smarthome domain:');
console.log(JSON.stringify(smarthome, null, 2));
