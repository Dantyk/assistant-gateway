// Test notes adaptéra priamo
import notesAdapter from './src/plugins/notes-adapter.mjs';

console.log('🔍 Testing notes adapter directly...');

try {
  const result = await notesAdapter.processOperation('smarthome_notes', 'notes_list', {});
  console.log('✅ Notes result:', JSON.stringify(result, null, 2));
} catch (error) {
  console.error('❌ Error:', error);
}