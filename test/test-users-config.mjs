#!/usr/bin/env node
/**
 * Test users configuration loading
 * Usage: node test/test-users-config.mjs
 */

import { loadConfig } from '../src/core/loader.mjs';
import { loadUsersConfig } from '../src/core/auth/load-users-config.mjs';
import { resolveUserFromIP } from '../src/core/auth/ip-to-user-mapping.mjs';

console.log('🧪 Testing users configuration loading\n');

// 1. Load main config
console.log('1️⃣  Loading main config...');
const cfg = loadConfig();
console.log(`   ✅ Config loaded, auth.users_config = ${cfg.auth?.users_config || 'NOT SET'}\n`);

// 2. Load users config
console.log('2️⃣  Loading users config...');
const authConfig = await loadUsersConfig(cfg.auth);
console.log(`   ✅ Users loaded: ${authConfig.users?.length || 0}`);
console.log(`   ✅ Roles defined: ${authConfig.roles?.length || 0}`);
console.log(`   ✅ IP mappings: ${Object.keys(authConfig.ip_to_user_map || {}).length}`);
console.log(`   ✅ CIDR mappings: ${authConfig.ip_cidr_to_user?.length || 0}\n`);

// 3. Test IP resolution
console.log('3️⃣  Testing IP → User resolution...');
const testIPs = [
  '192.168.1.74',   // lubo (static)
  '192.168.1.100',  // daniel (static)
  '192.168.1.10',   // danka (CIDR)
  '192.168.1.202',  // guest (CIDR range)
  '192.168.1.99',   // unknown
];

for (const ip of testIPs) {
  const user = await resolveUserFromIP(ip, authConfig, null);
  console.log(`   ${ip} → ${user || 'NOT FOUND'}`);
}

console.log('\n✅ Test completed!');
