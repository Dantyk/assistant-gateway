#!/usr/bin/env node
/**
 * test/test-acl.mjs
 * Unit tests for capability-based ACL (src/router/rbac.mjs)
 * 
 * Test cases:
 * 1. Wildcard "*" allows all capabilities
 * 2. Prefix wildcard "wifi.*" matches wifi.password.set, wifi.ssid.get
 * 3. Suffix wildcard "*.set" matches lights.set, climate.set
 * 4. Deny-first logic: deny takes precedence over allow
 * 5. Role-based filtering
 */

import { isCapabilityAllowed } from '../src/router/rbac.mjs';
import { loadConfig } from '../src/core/loader.mjs';

const TESTS = [];
let passCount = 0;
let failCount = 0;

function test(name, fn) {
  TESTS.push({ name, fn });
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(`${message}\n  Expected: ${expected}\n  Actual: ${actual}`);
  }
}

// ============================================================================
// Test 1: Admin wildcard "*" allows everything
// ============================================================================
test('ACL-01: Admin wildcard "*" allows all capabilities', async () => {
  const cfg = await loadConfig();
  
  const testCases = [
    'lights.set',
    'wifi.password.set',
    'firewall.port.forward',
    'device.block',
    'note.set',
    'custom.capability'
  ];
  
  for (const capabilityId of testCases) {
    const result = isCapabilityAllowed({
      user: 'test_admin',
      role: 'admin',
      capabilityId,
      cfg
    });
    
    assert(result, `Admin should be allowed: ${capabilityId}`);
  }
});

// ============================================================================
// Test 2: Prefix wildcard "wifi.*"
// ============================================================================
test('ACL-02: Prefix wildcard "wifi.*" matches wifi.* capabilities', async () => {
  const cfg = await loadConfig();
  
  // Create custom config with wifi.* allow
  const customCfg = JSON.parse(JSON.stringify(cfg));
  customCfg.acl = customCfg.acl || {};
  customCfg.acl.roles = customCfg.acl.roles || {};
  customCfg.acl.roles.test_role = {
    allow_capabilities: ['wifi.*'],
    deny_capabilities: []
  };
  
  const allowed = [
    'wifi.password.set',
    'wifi.ssid.get',
    'wifi.channel.set',
    'wifi.security.update'
  ];
  
  const denied = [
    'firewall.port.forward',
    'lights.set',
    'note.get'
  ];
  
  for (const capabilityId of allowed) {
    const result = isCapabilityAllowed({
      user: 'test_user',
      role: 'test_role',
      capabilityId,
      cfg: customCfg
    });
    
    assert(result, `Should be allowed: ${capabilityId}`);
  }
  
  for (const capabilityId of denied) {
    const result = isCapabilityAllowed({
      user: 'test_user',
      role: 'test_role',
      capabilityId,
      cfg: customCfg
    });
    
    assert(!result, `Should be denied: ${capabilityId}`);
  }
});

// ============================================================================
// Test 3: Suffix wildcard "*.set"
// ============================================================================
test('ACL-03: Suffix wildcard "*.set" matches *.set capabilities', async () => {
  const cfg = await loadConfig();
  
  // Create custom config with *.set deny
  const customCfg = JSON.parse(JSON.stringify(cfg));
  customCfg.acl = customCfg.acl || {};
  customCfg.acl.roles = customCfg.acl.roles || {};
  customCfg.acl.roles.readonly = {
    allow_capabilities: ['*'],
    deny_capabilities: ['*.set']
  };
  
  const denied = [
    'lights.set',
    'climate.set',
    'wifi.password.set',
    'note.set'
  ];
  
  const allowed = [
    'lights.get',
    'climate.get',
    'notes.list',
    'devices.list'
  ];
  
  for (const capabilityId of denied) {
    const result = isCapabilityAllowed({
      user: 'readonly_user',
      role: 'readonly',
      capabilityId,
      cfg: customCfg
    });
    
    assert(!result, `Should be denied: ${capabilityId}`);
  }
  
  for (const capabilityId of allowed) {
    const result = isCapabilityAllowed({
      user: 'readonly_user',
      role: 'readonly',
      capabilityId,
      cfg: customCfg
    });
    
    assert(result, `Should be allowed: ${capabilityId}`);
  }
});

// ============================================================================
// Test 4: Deny-first logic
// ============================================================================
test('ACL-04: Deny-first logic (deny takes precedence over allow)', async () => {
  const cfg = await loadConfig();
  
  // Create custom config with conflicting rules
  const customCfg = JSON.parse(JSON.stringify(cfg));
  customCfg.acl = customCfg.acl || {};
  customCfg.acl.roles = customCfg.acl.roles || {};
  customCfg.acl.roles.conflict_test = {
    allow_capabilities: ['wifi.*', 'lights.*'],
    deny_capabilities: ['wifi.password.set', 'lights.set']
  };
  
  // Specifically denied despite being in allow wildcard
  const denied = [
    'wifi.password.set',
    'lights.set'
  ];
  
  // Other wifi.* and lights.* should be allowed
  const allowed = [
    'wifi.ssid.get',
    'wifi.channel.set',
    'lights.get',
    'lights.list'
  ];
  
  for (const capabilityId of denied) {
    const result = isCapabilityAllowed({
      user: 'conflict_user',
      role: 'conflict_test',
      capabilityId,
      cfg: customCfg
    });
    
    assert(!result, `Deny should take precedence: ${capabilityId}`);
  }
  
  for (const capabilityId of allowed) {
    const result = isCapabilityAllowed({
      user: 'conflict_user',
      role: 'conflict_test',
      capabilityId,
      cfg: customCfg
    });
    
    assert(result, `Should be allowed (not in deny): ${capabilityId}`);
  }
});

// ============================================================================
// Test 5: Kid role restrictions
// ============================================================================
test('ACL-05: Kid role restrictions from config', async () => {
  const cfg = await loadConfig();
  
  // Kid can only read, cannot modify network settings
  const allowed = [
    'lights.get',
    'climate.get',
    'note.get',
    'note.set',      // Specifically allowed for kids
    'notes.list'
  ];
  
  const denied = [
    'wifi.password.set',
    'wifi.ssid.set',
    'firewall.port.forward',
    'device.block',
    'lights.set',    // *.set denied except note.set
    'climate.set'
  ];
  
  for (const capabilityId of allowed) {
    const result = isCapabilityAllowed({
      user: 'test_kid',
      role: 'kid',
      capabilityId,
      cfg
    });
    
    assert(result, `Kid should be allowed: ${capabilityId}`);
  }
  
  for (const capabilityId of denied) {
    const result = isCapabilityAllowed({
      user: 'test_kid',
      role: 'kid',
      capabilityId,
      cfg
    });
    
    assert(!result, `Kid should be denied: ${capabilityId}`);
  }
});

// ============================================================================
// Test 6: Parent role permissions
// ============================================================================
test('ACL-06: Parent role has broad permissions', async () => {
  const cfg = await loadConfig();
  
  const allowed = [
    'lights.set',
    'scenes.activate',
    'climate.set',
    'blinds.set',
    'wifi.password.set',
    'dhcp.lease.list',
    'firewall.port.forward',
    'device.block',
    'quota.get',
    'note.set',
    'notes.search'
  ];
  
  for (const capabilityId of allowed) {
    const result = isCapabilityAllowed({
      user: 'test_parent',
      role: 'parent',
      capabilityId,
      cfg
    });
    
    assert(result, `Parent should be allowed: ${capabilityId}`);
  }
});

// ============================================================================
// Test 7: Guest role (very restricted)
// ============================================================================
test('ACL-07: Guest role minimal permissions', async () => {
  const cfg = await loadConfig();
  
  const allowed = [
    'climate.get',
    'note.get',
    'notes.list'
  ];
  
  const denied = [
    'lights.set',
    'note.set',      // *.set denied for guests
    'wifi.password.set',
    'device.block',
    'scenes.activate'
  ];
  
  for (const capabilityId of allowed) {
    const result = isCapabilityAllowed({
      user: 'test_guest',
      role: 'guest',
      capabilityId,
      cfg
    });
    
    assert(result, `Guest should be allowed: ${capabilityId}`);
  }
  
  for (const capabilityId of denied) {
    const result = isCapabilityAllowed({
      user: 'test_guest',
      role: 'guest',
      capabilityId,
      cfg
    });
    
    assert(!result, `Guest should be denied: ${capabilityId}`);
  }
});

// ============================================================================
// Test Runner
// ============================================================================
async function runTests() {
  console.log('🧪 ACL UNIT TESTS');
  console.log('='.repeat(70));
  console.log();
  
  for (const { name, fn } of TESTS) {
    try {
      await fn();
      console.log(`✅ ${name}`);
      passCount++;
    } catch (err) {
      console.log(`❌ ${name}`);
      console.log(`   Error: ${err.message}`);
      if (err.stack) {
        console.log(`   Stack: ${err.stack.split('\n').slice(1, 4).join('\n')}`);
      }
      failCount++;
    }
  }
  
  console.log();
  console.log('='.repeat(70));
  console.log(`Results: ${passCount} passed, ${failCount} failed (${TESTS.length} total)`);
  console.log('='.repeat(70));
  
  process.exit(failCount > 0 ? 1 : 0);
}

runTests();
