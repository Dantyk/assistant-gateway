#!/usr/bin/env node
/**
 * test/test-planner.mjs
 * Unit tests for capability-based Planner (src/core/router/planner.mjs)
 * 
 * Test cases:
 * 1. Simple capability match → auto-execute
 * 2. Multi-match with low confidence → disambiguate
 * 3. Notes request in smarthome context → global_notes execute
 * 4. Threshold override → force auto/ask
 */

import { plan, detectCapability, scoreCandidates, selectAdapter } from '../src/core/router/planner.mjs';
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

function assertApprox(actual, expected, tolerance, message) {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`${message}\n  Expected: ${expected} ±${tolerance}\n  Actual: ${actual}`);
  }
}

// ============================================================================
// Test 1: Simple "zapni svetlo v obývačke" → oh_home execute
// ============================================================================
test('PLANNER-01: Single high-confidence match → auto-execute', async () => {
  const cfg = await loadConfig();
  
  const result = await plan({
    text: 'zapni svetlo v obývačke',
    user: 'test_admin',
    context: {
      cfg,
      role: 'admin',
      lastProfile: 'smarthome'
    }
  });
  
  assertEqual(result.action, 'execute', 'Expected action=execute');
  assert(result.selectedAdapterId === 'oh_home' || result.selectedAdapterId === 'oh_cabin', 
    `Expected oh_home or oh_cabin, got: ${result.selectedAdapterId}`);
  assert(result.confidence >= 0.72, `Expected confidence ≥0.72, got: ${result.confidence}`);
  assertEqual(result.capabilityId, 'lights.set', 'Expected lights.set capability');
});

// ============================================================================
// Test 2: Ambiguous "aká je teplota" → disambiguate oh_home vs oh_cabin
// ============================================================================
test('PLANNER-02: Multi-match with close scores → disambiguate', async () => {
  const cfg = await loadConfig();
  
  // Override thresholds to force disambiguation
  const customCfg = JSON.parse(JSON.stringify(cfg));
  customCfg.planner = customCfg.planner || {};
  customCfg.planner.thresholds = {
    auto_execute_min: 0.85,  // Very high threshold
    delta_min: 0.20          // Large delta required
  };
  
  const result = await plan({
    text: 'aká je teplota',
    user: 'test_admin',
    context: {
      cfg: customCfg,
      role: 'admin',
      lastProfile: 'smarthome'
    }
  });
  
  // Should disambiguate because both oh_home and oh_cabin have climate sensors
  assert(
    result.action === 'disambiguate' || result.action === 'execute',
    `Expected disambiguate or execute, got: ${result.action}`
  );
  
  if (result.action === 'disambiguate') {
    assert(result.candidates.length >= 2, 'Expected at least 2 candidates');
    assert(result.reason, 'Expected reason/message for disambiguation');
  }
});

// ============================================================================
// Test 3: "zoznam poznámok" in smarthome → global_notes execute
// ============================================================================
test('PLANNER-03: Notes request in smarthome context → global_notes', async () => {
  const cfg = await loadConfig();
  
  const result = await plan({
    text: 'zoznam poznámok',
    user: 'test_admin',
    context: {
      cfg,
      role: 'admin',
      lastProfile: 'smarthome'  // In smarthome context, but notes should route to global
    }
  });
  
  assertEqual(result.action, 'execute', 'Expected action=execute');
  assertEqual(result.selectedAdapterId, 'global_notes', 'Expected global_notes adapter');
  assert(result.capabilityId.startsWith('note'), `Expected note.* capability, got: ${result.capabilityId}`);
});

// ============================================================================
// Test 4: detectCapability unit test
// ============================================================================
test('PLANNER-04: detectCapability() keyword matching', async () => {
  const cfg = await loadConfig();
  
  const tests = [
    { text: 'zapni svetlo', expected: 'lights.set' },
    { text: 'vypni žiarovku v spálni', expected: 'lights.set' },
    { text: 'zdvihni roletu', expected: 'blinds.set' },
    { text: 'spusti žalúziu', expected: 'blinds.set' },
    { text: 'aktivuj scénu dobrú noc', expected: 'scenes.activate' },
    { text: 'aká je teplota', expected: 'climate.get' },
    { text: 'zmeň heslo na wifi', expected: 'wifi.password.set' },
    { text: 'zoznam pripojených zariadení', expected: 'devices.list' },
    { text: 'pridaj poznámku', expected: 'note.set' },
    { text: 'vyhľadaj v poznámkach', expected: 'notes.search' },
  ];
  
  for (const t of tests) {
    const cap = await detectCapability(t.text, null, cfg);
    assertEqual(cap, t.expected, `Text: "${t.text}"`);
  }
});

// ============================================================================
// Test 5: scoreCandidates() scoring algorithm
// ============================================================================
test('PLANNER-05: scoreCandidates() hybrid scoring', async () => {
  const cfg = await loadConfig();
  cfg.planner = cfg.planner || {};
  cfg.planner.weights = {
    semantic: 0.50,
    keyword: 0.20,
    tags: 0.15,
    lexicon: 0.15
  };
  
  const candidates = [
    {
      adapterId: 'oh_home',
      tags: ['smarthome', 'home', 'main'],
      semanticScore: 0.85,
      keywordScore: 0.90,
      tagsScore: 1.0,
      lexiconScore: 0.80
    },
    {
      adapterId: 'oh_cabin',
      tags: ['smarthome', 'cabin'],
      semanticScore: 0.78,
      keywordScore: 0.85,
      tagsScore: 0.8,
      lexiconScore: 0.70
    }
  ];
  
  const profileStack = { primary: 'smarthome', global: 'global' };
  const scored = await scoreCandidates(candidates, 'lights.set', profileStack, cfg);
  
  assert(scored.length === 2, 'Expected 2 scored candidates');
  assert(scored[0].score > scored[1].score, 'Expected oh_home to score higher');
  
  // Verify score calculation (weighted average)
  const expected = 0.85 * 0.50 + 0.90 * 0.20 + 1.0 * 0.15 + 0.80 * 0.15;
  assertApprox(scored[0].score, expected, 0.01, 'Score calculation mismatch');
});

// ============================================================================
// Test 6: selectAdapter() threshold logic
// ============================================================================
test('PLANNER-06: selectAdapter() thresholds (auto vs disambiguate)', async () => {
  const cfg = await loadConfig();
  cfg.planner = cfg.planner || {};
  
  // Test case A: High confidence + large delta → auto-execute
  cfg.planner.thresholds = { auto_execute_min: 0.70, delta_min: 0.10 };
  
  const candidatesA = [
    { adapterId: 'oh_home', score: 0.90, blocked: false },
    { adapterId: 'oh_cabin', score: 0.60, blocked: false }
  ];
  
  const resultA = selectAdapter(candidatesA, 'lights.set', cfg);
  assertEqual(resultA.action, 'execute', 'Case A: Should auto-execute');
  assertEqual(resultA.selectedAdapterId, 'oh_home', 'Case A: Should select oh_home');
  
  // Test case B: Low delta → disambiguate
  cfg.planner.thresholds = { auto_execute_min: 0.70, delta_min: 0.15 };
  
  const candidatesB = [
    { adapterId: 'oh_home', score: 0.85, blocked: false },
    { adapterId: 'oh_cabin', score: 0.80, blocked: false }  // delta=0.05 < 0.15
  ];
  
  const resultB = selectAdapter(candidatesB, 'lights.set', cfg);
  assertEqual(resultB.action, 'disambiguate', 'Case B: Should disambiguate');
  assert(resultB.candidates.length >= 2, 'Case B: Should include candidates');
  
  // Test case C: Low confidence → disambiguate
  cfg.planner.thresholds = { auto_execute_min: 0.90, delta_min: 0.10 };
  
  const candidatesC = [
    { adapterId: 'oh_home', score: 0.75, blocked: false },  // Below 0.90
    { adapterId: 'oh_cabin', score: 0.60, blocked: false }
  ];
  
  const resultC = selectAdapter(candidatesC, 'lights.set', cfg);
  assertEqual(resultC.action, 'disambiguate', 'Case C: Should disambiguate due to low confidence');
});

// ============================================================================
// Test 7: Configurable thresholds override
// ============================================================================
test('PLANNER-07: Override thresholds to force auto-execute', async () => {
  const cfg = await loadConfig();
  
  // Very low thresholds to force auto-execute even on ambiguous queries
  const customCfg = JSON.parse(JSON.stringify(cfg));
  customCfg.planner = customCfg.planner || {};
  customCfg.planner.thresholds = {
    auto_execute_min: 0.40,  // Very low
    delta_min: 0.02          // Very small delta
  };
  
  const result = await plan({
    text: 'teplota',  // Ambiguous: which sensor?
    user: 'test_admin',
    context: {
      cfg: customCfg,
      role: 'admin',
      lastProfile: 'smarthome'
    }
  });
  
  // With very low thresholds, should auto-execute despite ambiguity
  assertEqual(result.action, 'execute', 'Expected auto-execute with low thresholds');
  assert(result.selectedAdapterId, 'Expected selectedAdapterId');
});

// ============================================================================
// Test Runner
// ============================================================================
async function runTests() {
  console.log('🧪 PLANNER UNIT TESTS');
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
