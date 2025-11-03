import { evalPolicies } from '../src/core/policy/abac.mjs';
import YAML from 'yaml';
import fs from 'fs';

// Load real security.yaml
const securityYaml = fs.readFileSync('./config/security.yaml', 'utf8');
const config = YAML.parse(securityYaml);
const policies = config.policies;

console.log('🧪 Testing risky operations require confirmation\n');

// Test 1: Admin tries kids_set_limit without confirmation
console.log('Test 1: Admin tries kids.set_limit without confirmed flag');
const ctx1 = {
  actor: 'admin',
  role: 'admin',
  instanceId: 'kidsweb',
  capability: 'kids.set_limit',
  ip: '192.168.1.100',
  confirmed: false,
  now: new Date()
};

const result1 = evalPolicies(policies, ctx1);
console.log('  Result:', result1);
if (result1.need_confirm === true && result1.ok === false) {
  console.log('  ✅ PASS: Requires confirmation as expected\n');
} else {
  console.log('  ❌ FAIL: Should require confirmation!\n');
  process.exit(1);
}

// Test 2: Admin confirms kids_set_limit
console.log('Test 2: Admin confirms kids.set_limit');
const ctx2 = {
  ...ctx1,
  confirmed: true
};

const result2 = evalPolicies(policies, ctx2);
console.log('  Result:', result2);
if (result2.ok === true && !result2.need_confirm) {
  console.log('  ✅ PASS: Allowed after confirmation\n');
} else {
  console.log('  ❌ FAIL: Should be allowed after confirmation!\n');
  process.exit(1);
}

// Test 3: Admin tries wifi.set without confirmation
console.log('Test 3: Admin tries wifi.set without confirmed flag');
const ctx3 = {
  actor: 'admin',
  role: 'admin',
  instanceId: 'kidsweb',
  capability: 'wifi.set',
  ip: '192.168.1.100',
  confirmed: false,
  now: new Date()
};

const result3 = evalPolicies(policies, ctx3);
console.log('  Result:', result3);
if (result3.need_confirm === true && result3.ok === false) {
  console.log('  ✅ PASS: Requires confirmation as expected\n');
} else {
  console.log('  ❌ FAIL: Should require confirmation!\n');
  process.exit(1);
}

// Test 4: Admin tries safe operation (no confirmation needed)
console.log('Test 4: Admin tries devices.list (safe operation)');
const ctx4 = {
  actor: 'admin',
  role: 'admin',
  instanceId: 'kidsweb',
  capability: 'devices.list',
  ip: '192.168.1.100',
  confirmed: false,
  now: new Date()
};

const result4 = evalPolicies(policies, ctx4);
console.log('  Result:', result4);
if (result4.ok === true && !result4.need_confirm) {
  console.log('  ✅ PASS: Allowed without confirmation (safe operation)\n');
} else {
  console.log('  ❌ FAIL: Safe operation should not require confirmation!\n');
  process.exit(1);
}

console.log('✅ All tests passed!');
