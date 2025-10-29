#!/usr/bin/env node
// test/test-profiles-overlay.mjs
// Tests for overlay profile system: activation, scoring, TTL, end keywords

import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

// Load config
const cfgPath = path.join(root, 'config', 'assistant.yaml');
const YAML = (await import('yaml')).default;
const cfg = YAML.parse(fs.readFileSync(cfgPath, 'utf-8'));

console.log('🧪 Testing Overlay Profiles...\n');

// Mock notes plugin
const mockNotesPlugin = {
  operations: {
    note_get: async ({ key }) => {
      // Mock storage
      if (!mockNotesPlugin._storage) mockNotesPlugin._storage = {};
      const value = mockNotesPlugin._storage[key];
      return value ? { value } : null;
    },
    note_set: async ({ key, value }) => {
      if (!mockNotesPlugin._storage) mockNotesPlugin._storage = {};
      mockNotesPlugin._storage[key] = value;
      return { success: true };
    }
  },
  _storage: {}
};

// Import overlay functions
const { 
  resolveOverlayStack, 
  activateOverlay, 
  deactivateOverlay,
  clearOverlays,
  getActiveOverlays 
} = await import(path.join(root, 'src', 'core', 'router', 'profile-resolver.mjs'));

const { plan } = await import(path.join(root, 'src', 'core', 'router', 'planner.mjs'));

// Test 1: Auto-activation by keywords
console.log('📝 Test 1: Auto-activation by keywords');
const actor1 = 'test-user-1';
const userInput1 = 'zmena wifi hesla na kidsweb';

const overlays1 = await resolveOverlayStack(actor1, userInput1, cfg, mockNotesPlugin);
console.log(`   Input: "${userInput1}"`);
console.log(`   Active overlays: [${overlays1.map(o => o.id).join(', ')}]`);

const hasWifiOverlay = overlays1.some(o => o.id === 'wifi-troubleshooting');
if (hasWifiOverlay) {
  console.log('   ✅ PASS: wifi-troubleshooting overlay auto-activated');
} else {
  console.log('   ❌ FAIL: wifi-troubleshooting overlay NOT activated');
}

// Test 2: Planner with overlay preference
console.log('\n📝 Test 2: Planner with overlay preference');
const userInput2 = 'wifi heslo na kidsweb';
const context2 = {
  cfg,
  role: 'parent',
  notesPlugin: mockNotesPlugin
};

try {
  const planResult = await plan({ 
    text: userInput2, 
    user: actor1, 
    context: context2 
  });
  
  console.log(`   Input: "${userInput2}"`);
  console.log(`   Action: ${planResult.action}`);
  console.log(`   Selected adapter: ${planResult.selectedAdapterId}`);
  console.log(`   Overlays in stack: [${(planResult.profileStack?.overlays || []).map(o => o.id).join(', ')}]`);
  
  // Check if kidsweb was selected (openwrt adapter with [wifi, router] tags)
  if (planResult.selectedAdapterId === 'kidsweb') {
    console.log('   ✅ PASS: kidsweb adapter selected (matches wifi overlay tags)');
  } else {
    console.log(`   ⚠️  WARN: Expected kidsweb, got ${planResult.selectedAdapterId}`);
  }
} catch (error) {
  console.log(`   ❌ FAIL: Planner error: ${error.message}`);
}

// Test 3: End keywords deactivation
console.log('\n📝 Test 3: End keywords deactivation');
const userInput3 = 'koniec wifi';

const overlaysBefore = await getActiveOverlays(actor1, mockNotesPlugin);
console.log(`   Overlays before: [${overlaysBefore.map(o => o.id).join(', ')}]`);

const overlays3 = await resolveOverlayStack(actor1, userInput3, cfg, mockNotesPlugin);
console.log(`   Input: "${userInput3}"`);
console.log(`   Overlays after: [${overlays3.map(o => o.id).join(', ')}]`);

const stillActive = overlays3.some(o => o.id === 'wifi-troubleshooting');
if (!stillActive) {
  console.log('   ✅ PASS: wifi-troubleshooting overlay deactivated by end keyword');
} else {
  console.log('   ❌ FAIL: wifi-troubleshooting overlay still active');
}

// Test 4: Manual activation/deactivation
console.log('\n📝 Test 4: Manual activation/deactivation');
const actor2 = 'test-user-2';

// Activate
const activated = await activateOverlay(actor2, 'wifi-troubleshooting', cfg, mockNotesPlugin);
console.log(`   Activate "wifi-troubleshooting": ${activated ? '✅ Success' : '❌ Failed'}`);

// Check active
const active4 = await getActiveOverlays(actor2, mockNotesPlugin);
console.log(`   Active overlays: [${active4.map(o => o.id).join(', ')}]`);

// Deactivate
const deactivated = await deactivateOverlay(actor2, 'wifi-troubleshooting', cfg, mockNotesPlugin);
console.log(`   Deactivate "wifi-troubleshooting": ${deactivated ? '✅ Success' : '❌ Failed'}`);

// Check cleared
const active4b = await getActiveOverlays(actor2, mockNotesPlugin);
if (active4b.length === 0) {
  console.log('   ✅ PASS: Overlay deactivated successfully');
} else {
  console.log('   ❌ FAIL: Overlay still active after deactivation');
}

// Test 5: TTL expiration
console.log('\n📝 Test 5: TTL expiration (simulated)');
const actor3 = 'test-user-3';

// Manually inject expired overlay
const expiredTime = Date.now() - (16 * 60 * 1000); // 16 minutes ago (> 15 min TTL)
const key = `profile.${actor3}.overlay.active`;
await mockNotesPlugin.operations.note_set({
  key,
  value: JSON.stringify({
    overlays: [
      { id: 'wifi-troubleshooting', startedAt: expiredTime, ttl: 900, scope: 'session' }
    ],
    updatedAt: expiredTime
  })
});

// Resolve stack (should remove expired)
const overlays5 = await resolveOverlayStack(actor3, 'test input', cfg, mockNotesPlugin);
console.log(`   Overlays after TTL check: [${overlays5.map(o => o.id).join(', ')}]`);

if (overlays5.length === 0) {
  console.log('   ✅ PASS: Expired overlay removed by TTL enforcement');
} else {
  console.log('   ❌ FAIL: Expired overlay still present');
}

// Test 6: Clear all overlays
console.log('\n📝 Test 6: Clear all overlays');
const actor4 = 'test-user-4';

// Activate 2 overlays
await activateOverlay(actor4, 'wifi-troubleshooting', cfg, mockNotesPlugin);

const activeBefore = await getActiveOverlays(actor4, mockNotesPlugin);
console.log(`   Overlays before clear: [${activeBefore.map(o => o.id).join(', ')}]`);

// Clear
const count = await clearOverlays(actor4, mockNotesPlugin);
console.log(`   Cleared ${count} overlays`);

const activeAfter = await getActiveOverlays(actor4, mockNotesPlugin);
if (activeAfter.length === 0) {
  console.log('   ✅ PASS: All overlays cleared successfully');
} else {
  console.log('   ❌ FAIL: Some overlays still active after clear');
}

console.log('\n✅ Overlay profile tests complete!');
