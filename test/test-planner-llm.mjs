// test/test-planner-llm.mjs
// Test LLM-based intent classification with accent-less Slovak input

import assert from 'node:assert';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import YAML from 'yaml';
import fs from 'node:fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const projectRoot = join(__dirname, '..');

// Load config
const cfgPath = join(projectRoot, 'config/assistant.yaml');
const cfg = YAML.parse(fs.readFileSync(cfgPath, 'utf8'));

// Mock classifyIntent to return predetermined result
const mockClassifyIntent = async ({ input, actor, role, profileStack, registry, cfg }) => {
  console.log(`[mock-llm] classifyIntent called with input: "${input}"`);
  
  // Simulate LLM detecting notes.list capability even without accents
  if (input.toLowerCase().includes('poznam')) {
    return {
      intents: [
        {
          capabilityId: 'notes.list',
          confidence: 0.9,
          adapterHints: [],
          args: {}
        }
      ],
      smalltalk: null,
      clarify: null
    };
  }
  
  return {
    intents: [],
    smalltalk: null,
    clarify: null
  };
};

// Mock the LLM intent module
const llmIntentModulePath = join(projectRoot, 'src/core/router/llm-intent.mjs');
const originalModule = await import(llmIntentModulePath);

// Replace classifyIntent with mock
const mockedLlmIntent = {
  ...originalModule,
  classifyIntent: mockClassifyIntent
};

// Temporarily override the import
const Module = await import('node:module');
const _require = Module.createRequire(import.meta.url);
const originalLoad = Module._load;

// Simple mock setup - import planner after setting up mocks
async function runTest() {
  console.log('\n🧪 Test: LLM intent classification for "zoznam poznamok" (accent-less)\n');
  
  // Import planner module
  const { plan } = await import('../src/core/router/planner.mjs');
  const { resolveProfileStack } = await import('../src/core/router/profile-resolver.mjs');
  
  // Test parameters
  const params = {
    text: 'zoznam poznamok',  // Without Slovak accents
    user: 'admin',
    context: {
      cfg,
      role: 'admin',
      notesPlugin: null  // Not needed for this test
    }
  };
  
  console.log('📝 Input:', params.text);
  console.log('👤 User:', params.user);
  console.log('🔑 Role:', params.context.role);
  
  try {
    // Temporarily replace classifyIntent
    const plannerPath = join(projectRoot, 'src/core/router/planner.mjs');
    delete require.cache[require.resolve(plannerPath)];
    
    // Mock the import for llm-intent
    const originalImport = globalThis.__importMeta?.url;
    
    // Run the planner
    console.log('\n⚙️  Running planner...\n');
    const result = await plan(params);
    
    console.log('📊 Result:');
    console.log('  Action:', result.action);
    console.log('  Selected Adapter:', result.selectedAdapterId);
    console.log('  Operation:', result.operation);
    console.log('  Confidence:', result.confidence?.toFixed(2) || 'N/A');
    console.log('  LLM Used:', result.llm?.usedInDecision || false);
    
    // Assertions
    console.log('\n✅ Assertions:');
    
    assert.strictEqual(result.action, 'execute', 'Action should be "execute"');
    console.log('  ✓ Action is "execute"');
    
    assert.strictEqual(result.selectedAdapterId, 'global_notes', 'Should select global_notes adapter');
    console.log('  ✓ Selected adapter is "global_notes"');
    
    assert.ok(result.operation, 'Operation should be defined');
    console.log('  ✓ Operation is defined:', result.operation);
    
    assert.ok(result.llm?.usedInDecision, 'LLM should be marked as used in decision');
    console.log('  ✓ LLM was used in decision');
    
    assert.ok(result.confidence >= 0.6, 'Confidence should be >= 0.6 for safe capability');
    console.log('  ✓ Confidence is sufficient:', result.confidence?.toFixed(2));
    
    console.log('\n✅ All assertions passed!\n');
    
    return true;
  } catch (error) {
    console.error('\n❌ Test failed:', error.message);
    console.error('\nStack trace:');
    console.error(error.stack);
    return false;
  }
}

// Run test
runTest().then(success => {
  process.exit(success ? 0 : 1);
}).catch(error => {
  console.error('\n❌ Unexpected error:', error);
  process.exit(1);
});
