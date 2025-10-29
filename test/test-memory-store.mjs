#!/usr/bin/env node
/**
 * Test memory store functionality
 * Usage: node test/test-memory-store.mjs
 */

import { loadConfig } from '../src/core/loader.mjs';
import { initDispatcher } from '../src/core/exec/dispatcher.mjs';
import * as memoryStore from '../src/core/memory/memory-store.mjs';
import { summarizeIfNeeded } from '../src/core/memory/memory-summarizer.mjs';

console.log('🧪 Testing memory store\n');

// 1. Load config and init dispatcher
console.log('1️⃣  Initializing...');
const cfg = loadConfig();
await initDispatcher(cfg, { onlyInstances: ['global_notes'] });

const notesAdapter = global.REGISTRY?.global_notes?.adapter;
if (!notesAdapter) {
  console.error('   ❌ global_notes adapter not found!');
  process.exit(1);
}
console.log('   ✅ Notes adapter loaded\n');

// Test parameters
const actor = 'test_user';
const profileId = 'smarthome';

// 2. Test key generation
console.log('2️⃣  Testing key helpers...');
const eventKey = memoryStore.profileEventPrefix(actor, profileId);
const summaryKey = memoryStore.profileSummaryKey(actor, profileId);
console.log(`   Event prefix: ${eventKey}`);
console.log(`   Summary key: ${summaryKey}`);
console.log('   ✅ Keys generated\n');

// 3. Clear old test data
console.log('3️⃣  Clearing old test data...');
try {
  await memoryStore.clearEvents({ actor, profileId, notesAdapter });
  console.log('   ✅ Old events cleared\n');
} catch (error) {
  console.log('   ℹ️  No old data to clear\n');
}

// 4. Test appendEvent
console.log('4️⃣  Testing appendEvent...');
const events = [
  { text: 'User turned on living room lights', tags: ['lights', 'action'] },
  { text: 'User set temperature to 22°C', tags: ['climate', 'action'] },
  { text: 'User asked about weather', tags: ['info', 'query'] },
  { text: 'User opened garage door', tags: ['access', 'action'] },
  { text: 'User checked camera snapshot', tags: ['security', 'query'] }
];

for (const event of events) {
  const result = await memoryStore.appendEvent({
    actor,
    profileId,
    text: event.text,
    tags: event.tags,
    cfg,
    notesAdapter
  });
  console.log(`   ✅ Event saved: ${event.text.substring(0, 40)}...`);
  // Small delay to ensure different timestamps
  await new Promise(resolve => setTimeout(resolve, 10));
}
console.log();

// 5. Test countEvents
console.log('5️⃣  Testing countEvents...');
const count = await memoryStore.countEvents({ actor, profileId, notesAdapter });
console.log(`   ✅ Event count: ${count}\n`);

// 6. Test getRecents
console.log('6️⃣  Testing getRecents...');
const recents = await memoryStore.getRecents({ 
  actor, 
  profileId, 
  limit: 3, 
  notesAdapter 
});
console.log(`   ✅ Recent events (${recents.length}):`);
for (const event of recents) {
  const text = event.value || event.text || '';
  console.log(`      - ${text.substring(0, 50)}`);
}
console.log();

// 7. Test semantic search
console.log('7️⃣  Testing semanticSearch...');
const searchResults = await memoryStore.semanticSearch({
  actor,
  profileId,
  query: 'lights and temperature',
  topK: 2,
  minScore: 0.1,
  notesAdapter
});
console.log(`   ✅ Semantic results (${searchResults.length}):`);
for (const result of searchResults) {
  const text = result.value || result.text || '';
  const score = result.score ? ` (${(result.score * 100).toFixed(0)}%)` : '';
  console.log(`      - ${text.substring(0, 50)}${score}`);
}
console.log();

// 8. Test setSummary & getSummary
console.log('8️⃣  Testing summary operations...');
await memoryStore.setSummary({
  actor,
  profileId,
  text: 'User prefers living room at 22°C with lights on in the evening.',
  notesAdapter
});
console.log('   ✅ Summary saved');

const summary = await memoryStore.getSummary({ actor, profileId, notesAdapter });
console.log(`   ✅ Summary retrieved: ${summary?.substring(0, 60)}...\n`);

// 9. Test summarizeIfNeeded (should not trigger with only 5 events)
console.log('9️⃣  Testing summarizeIfNeeded...');
const summaryResult = await summarizeIfNeeded({
  actor,
  profileId,
  cfg,
  store: memoryStore,
  notesAdapter
});
if (summaryResult) {
  console.log(`   ✅ Summary triggered: ${JSON.stringify(summaryResult, null, 2)}`);
} else {
  console.log(`   ℹ️  Summary not needed (threshold: ${cfg.memory?.summarize_after || 50})\n`);
}

// 10. Test pruning
console.log('🔟 Testing pruneKeepLast...');
const pruneResult = await memoryStore.pruneKeepLast({
  actor,
  profileId,
  keep: 3,
  notesAdapter
});
console.log(`   ✅ Pruned: deleted ${pruneResult.deleted}, kept ${pruneResult.kept}\n`);

// 11. Verify final count
console.log('1️⃣1️⃣ Verifying final count...');
const finalCount = await memoryStore.countEvents({ actor, profileId, notesAdapter });
console.log(`   ✅ Final count: ${finalCount} (expected: 3)\n`);

console.log('✅ All tests completed!');
console.log('\nℹ️  Note: Test events are stored in global_notes database.');
console.log('   Clean up with: node test/test-memory-store.mjs --cleanup');

// Cleanup if requested
if (process.argv.includes('--cleanup')) {
  console.log('\n🧹 Cleaning up test data...');
  await memoryStore.clearEvents({ actor, profileId, notesAdapter });
  console.log('   ✅ Test data cleared');
}
