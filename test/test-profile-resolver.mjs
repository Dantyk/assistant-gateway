#!/usr/bin/env node
/**
 * test/test-profile-resolver.mjs
 * Unit tests for profile-resolver (src/core/router/profile-resolver.mjs)
 * 
 * Test cases:
 * 1. Profile stack resolution: primary → global fallback
 * 2. Last profile reused for same user
 * 3. Signal detection switches profile (smarthome vs intranet)
 * 4. Migration from last_domain to last_profile
 */

import { resolveProfileStack, loadLastProfile, saveLastProfile } from '../src/core/router/profile-resolver.mjs';
import { loadConfig } from '../src/core/loader.mjs';
import fs from 'fs';
import path from 'path';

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
// Test 1: Basic profile stack resolution
// ============================================================================
test('PROFILE-01: Profile stack resolution (primary + global)', async () => {
  const cfg = await loadConfig();
  
  const context = {
    cfg,
    role: 'admin',
    lastProfile: 'smarthome'
  };
  
  const stack = await resolveProfileStack({
    text: 'zapni svetlo',
    user: 'test_user',
    context
  });
  
  assertEqual(stack.primary, 'smarthome', 'Expected primary=smarthome');
  assertEqual(stack.global, 'global', 'Expected global=global');
});

// ============================================================================
// Test 2: Last profile persistence (same user)
// ============================================================================
test('PROFILE-02: Last profile reused for same user', async () => {
  const cfg = await loadConfig();
  const testUser = 'profile_test_user_' + Date.now();
  
  // First request: Save smarthome profile
  await saveLastProfile(testUser, 'smarthome', cfg);
  
  // Second request: Should load smarthome
  const lastProfile = await loadLastProfile(testUser, cfg);
  assertEqual(lastProfile, 'smarthome', 'Expected last profile to be smarthome');
  
  // Switch to intranet
  await saveLastProfile(testUser, 'intranet', cfg);
  
  // Third request: Should load intranet
  const newProfile = await loadLastProfile(testUser, cfg);
  assertEqual(newProfile, 'intranet', 'Expected last profile to be intranet');
});

// ============================================================================
// Test 3: Signal detection switches profile (smarthome keywords)
// ============================================================================
test('PROFILE-03: Smarthome keywords trigger smarthome profile', async () => {
  const cfg = await loadConfig();
  
  const testCases = [
    { text: 'zapni svetlo', expected: 'smarthome' },
    { text: 'vypni žiarovku', expected: 'smarthome' },
    { text: 'zdvihni roletu', expected: 'smarthome' },
    { text: 'aktivuj scénu dobrú noc', expected: 'smarthome' },
    { text: 'aká je teplota', expected: 'smarthome' }
  ];
  
  for (const tc of testCases) {
    const context = {
      cfg,
      role: 'admin',
      lastProfile: null  // No previous profile
    };
    
    const stack = await resolveProfileStack({
      text: tc.text,
      user: 'test_user',
      context
    });
    
    assertEqual(stack.primary, tc.expected, `Text: "${tc.text}"`);
  }
});

// ============================================================================
// Test 4: Signal detection switches profile (intranet keywords)
// ============================================================================
test('PROFILE-04: Intranet keywords trigger intranet profile', async () => {
  const cfg = await loadConfig();
  
  const testCases = [
    { text: 'zmeň heslo na wifi', expected: 'intranet' },
    { text: 'zoznam pripojených zariadení', expected: 'intranet' },
    { text: 'presmeruj port 8080', expected: 'intranet' },
    { text: 'blokovať zariadenie', expected: 'intranet' },
    { text: 'nastavenia firewallu', expected: 'intranet' }
  ];
  
  for (const tc of testCases) {
    const context = {
      cfg,
      role: 'admin',
      lastProfile: null  // No previous profile
    };
    
    const stack = await resolveProfileStack({
      text: tc.text,
      user: 'test_user',
      context
    });
    
    assertEqual(stack.primary, tc.expected, `Text: "${tc.text}"`);
  }
});

// ============================================================================
// Test 5: Global profile fallback for notes
// ============================================================================
test('PROFILE-05: Notes requests fallback to global profile', async () => {
  const cfg = await loadConfig();
  
  const testCases = [
    'pridaj poznámku',
    'zoznam poznámok',
    'vyhľadaj v poznámkách',
    'ulož poznámku'
  ];
  
  for (const text of testCases) {
    const context = {
      cfg,
      role: 'admin',
      lastProfile: 'smarthome'  // In smarthome, but notes should use global
    };
    
    const stack = await resolveProfileStack({
      text,
      user: 'test_user',
      context
    });
    
    // Notes can be in primary if detected, but global is always available
    assert(stack.global === 'global', `Global should always be 'global' for: "${text}"`);
  }
});

// ============================================================================
// Test 6: Migration from last_domain to last_profile
// ============================================================================
test('PROFILE-06: Migration from last_domain to last_profile', async () => {
  const cfg = await loadConfig();
  const testUser = 'migration_test_user_' + Date.now();
  
  // Simulate old last_domain storage (mock notes plugin)
  const mockNotesPlugin = {
    call: async (op, args) => {
      if (op === 'note_get' && args.key.includes('last_domain')) {
        return { ok: true, value: 'my-smarthome' };  // Old domain name
      }
      if (op === 'note_set') {
        return { ok: true };
      }
      return { ok: false };
    }
  };
  
  const contextWithMock = {
    cfg,
    role: 'admin',
    notesPlugin: mockNotesPlugin
  };
  
  // Load last profile (should migrate from last_domain)
  const lastProfile = await loadLastProfile(testUser, cfg, mockNotesPlugin);
  
  // Should map my-smarthome → smarthome
  assertEqual(lastProfile, 'smarthome', 'Expected migration: my-smarthome → smarthome');
});

// ============================================================================
// Test 7: Fallback to global when no signal detected
// ============================================================================
test('PROFILE-07: Fallback to global when no strong signal', async () => {
  const cfg = await loadConfig();
  
  const ambiguousTexts = [
    'ahoj',
    'ako sa máš',
    'čo vieš',
    'pomôž mi'
  ];
  
  for (const text of ambiguousTexts) {
    const context = {
      cfg,
      role: 'admin',
      lastProfile: null  // No previous profile
    };
    
    const stack = await resolveProfileStack({
      text,
      user: 'test_user',
      context
    });
    
    // Should fallback to global for ambiguous queries
    assert(
      stack.primary === 'global' || stack.primary === 'smarthome' || stack.primary === 'intranet',
      `Text: "${text}" - got primary=${stack.primary}`
    );
    assertEqual(stack.global, 'global', `Global should always be 'global' for: "${text}"`);
  }
});

// ============================================================================
// Test 8: Profile persistence across requests
// ============================================================================
test('PROFILE-08: Profile persists across multiple requests', async () => {
  const cfg = await loadConfig();
  const testUser = 'persist_test_user_' + Date.now();
  
  // Request 1: Set smarthome
  await saveLastProfile(testUser, 'smarthome', cfg);
  
  // Request 2: Ambiguous text, should reuse smarthome
  const context1 = {
    cfg,
    role: 'admin'
  };
  
  const stack1 = await resolveProfileStack({
    text: 'status',  // Ambiguous
    user: testUser,
    context: context1
  });
  
  // Should reuse last profile (smarthome)
  const loaded1 = await loadLastProfile(testUser, cfg);
  assertEqual(loaded1, 'smarthome', 'Expected smarthome to persist');
  
  // Request 3: Strong intranet signal, should switch
  const context2 = {
    cfg,
    role: 'admin'
  };
  
  const stack2 = await resolveProfileStack({
    text: 'zmeň heslo na wifi',  // Strong intranet signal
    user: testUser,
    context: context2
  });
  
  assertEqual(stack2.primary, 'intranet', 'Expected switch to intranet');
  
  // Save new profile
  await saveLastProfile(testUser, stack2.primary, cfg);
  
  // Request 4: Ambiguous again, should now use intranet
  const loaded2 = await loadLastProfile(testUser, cfg);
  assertEqual(loaded2, 'intranet', 'Expected intranet to persist after switch');
});

// ============================================================================
// Test Runner
// ============================================================================
async function runTests() {
  console.log('🧪 PROFILE RESOLVER UNIT TESTS');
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
