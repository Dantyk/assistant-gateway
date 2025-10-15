#!/usr/bin/env node

// Jednoduchý test notes_list bez OpenAI závislosti
async function testNotesListDirectly() {
  console.log('🔧 Testing notes_list operation directly...\n');

  try {
    const { handle } = await import('./src/plugins/notes-adapter.mjs');
    
    const testInstance = {
      path: './instances/notes/global_notes',
      type: 'notes'
    };

    console.log('📝 Testing notes_list operation:');
    
    const result = await handle({
      instancePath: testInstance.path,
      instanceConfig: testInstance,
      op: 'notes_list',
      args: { limit: 5, format: 'summary' }
    });

    if (result.ok) {
      console.log(`✅ Success! Found ${result.total} notes`);
      console.log(`📊 Format: ${result.format}`);
      
      console.log('\n📋 Notes preview:');
      result.items.forEach((note, idx) => {
        console.log(`   ${idx + 1}. ${note.key} (${note.category})`);
        console.log(`      Preview: ${note.preview}`);
        console.log(`      Updated: ${note.updated}`);
        console.log('');
      });
      
      console.log('🎯 RESULT: notes_list operation works correctly!');
      console.log('💡 The operation is ready for web assistant usage.');
      
    } else {
      console.log(`❌ Error: ${result.error}`);
    }
    
  } catch (error) {
    console.log(`❌ Exception: ${error.message}`);
  }
}

testNotesListDirectly().catch(console.error);