#!/usr/bin/env node
/**
 * CI Test: Enforce safe planner thresholds
 * 
 * Validates that planner confidence thresholds are not dangerously low,
 * which could lead to accidental execution of unintended operations.
 * 
 * Safety thresholds:
 * - auto_execute_min >= 0.70 (70% confidence minimum)
 * - delta_min >= 0.10 (10% gap between top candidates)
 * - Risky capabilities must NOT reduce below 0.70
 */

import { loadAllConfigs } from '../src/core/config/load-all.mjs';
import assert from 'node:assert';

console.log('🔍 Testing planner threshold safety...\n');

// Load configuration
const cfg = loadAllConfigs('./config');
const planner = cfg.planner || {};
const thresholds = planner.thresholds || {};

// Test 1: Global auto_execute_min threshold
const autoExecuteMin = thresholds.auto_execute_min || 0;
console.log(`✓ Checking auto_execute_min: ${autoExecuteMin}`);
assert.ok(
  autoExecuteMin >= 0.70,
  `UNSAFE: planner.thresholds.auto_execute_min (${autoExecuteMin}) is below 0.70. This could cause accidental execution!`
);
console.log('  ✅ auto_execute_min >= 0.70\n');

// Test 2: Global delta_min threshold
const deltaMin = thresholds.delta_min || 0;
console.log(`✓ Checking delta_min: ${deltaMin}`);
assert.ok(
  deltaMin >= 0.10,
  `UNSAFE: planner.thresholds.delta_min (${deltaMin}) is below 0.10. This could cause disambiguation failures!`
);
console.log('  ✅ delta_min >= 0.10\n');

// Test 3: Per-capability overrides (risky operations must NOT weaken thresholds)
const riskyCapabilities = [
  'wifi.set',
  'openwrt.wifi.set',
  'firewall.set',
  'openwrt.firewall.set',
  'system.reboot',
  'openwrt.system.reboot',
  'net.reboot',
  'device.block'
];

const perCapability = thresholds.perCapability || {};
let overrideCount = 0;

for (const cap of riskyCapabilities) {
  if (perCapability[cap]) {
    overrideCount++;
    const capMin = perCapability[cap].auto_execute_min || autoExecuteMin;
    console.log(`✓ Checking risky capability "${cap}": ${capMin}`);
    assert.ok(
      capMin >= 0.70,
      `UNSAFE: perCapability["${cap}"].auto_execute_min (${capMin}) is below 0.70!`
    );
    console.log(`  ✅ ${cap} threshold safe (>= 0.70)\n`);
  }
}

console.log(`✅ All planner thresholds are safe!`);
console.log(`   Global: auto_execute_min=${autoExecuteMin}, delta_min=${deltaMin}`);
console.log(`   Risky capability overrides checked: ${overrideCount}/${riskyCapabilities.length}\n`);
