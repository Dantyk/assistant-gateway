#!/usr/bin/env node
/**
 * CLI tool to wipe and rebuild vector embeddings for a notes instance
 * 
 * Usage:
 *   node src/cli/vectors-rebuild.mjs [instanceId]
 *   npm run vectors:rebuild [instanceId]
 * 
 * Example:
 *   npm run vectors:rebuild global_notes
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import Database from 'better-sqlite3';
import yaml from 'js-yaml';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const base = path.resolve(__dirname, '../..');

// Parse arguments
const instanceId = process.argv[2] || 'global_notes';
const instPath = path.resolve(base, 'config/instances', `${instanceId}.yaml`);

console.log(`🔄 Vector Rebuild Tool`);
console.log(`   Instance: ${instanceId}`);
console.log(`   Config: ${instPath}\n`);

// Load instance config
if (!fs.existsSync(instPath)) {
  console.error(`❌ Instance config not found: ${instPath}`);
  console.error(`   Available instances in config/instances/:`);
  const instances = fs.readdirSync(path.join(base, 'config/instances'))
    .filter(f => f.endsWith('.yaml'))
    .map(f => '   - ' + f.replace('.yaml', ''));
  console.error(instances.join('\n'));
  process.exit(1);
}

const instConfig = yaml.load(fs.readFileSync(instPath, 'utf8'));

// Resolve paths (handle both relative and absolute)
const resolvePath = (p) => {
  if (!p) return null;
  if (path.isAbsolute(p)) return p;
  return path.resolve(path.dirname(instPath), p);
};

const notesDbPath = resolvePath(instConfig.storage?.notes_db);
const vectorDbPath = resolvePath(instConfig.storage?.vector_db);

if (!notesDbPath || !vectorDbPath) {
  console.error(`❌ Instance config missing storage paths`);
  console.error(`   Required: storage.notes_db and storage.vector_db`);
  process.exit(1);
}

console.log(`📂 Notes DB: ${notesDbPath}`);
console.log(`📂 Vector DB: ${vectorDbPath}\n`);

// Check notes DB exists
if (!fs.existsSync(notesDbPath)) {
  console.error(`❌ Notes database not found: ${notesDbPath}`);
  process.exit(1);
}

// Open databases
let notesDb, vectorDb;
try {
  notesDb = new Database(notesDbPath, { readonly: true });
  vectorDb = new Database(vectorDbPath);
  
  console.log(`✅ Databases opened`);
} catch (err) {
  console.error(`❌ Failed to open databases:`, err.message);
  process.exit(1);
}

try {
  // Count notes
  const noteCount = notesDb.prepare('SELECT COUNT(*) as count FROM notes').get().count;
  console.log(`📝 Found ${noteCount} notes\n`);
  
  if (noteCount === 0) {
    console.warn(`⚠️  No notes to index`);
    notesDb.close();
    vectorDb.close();
    process.exit(0);
  }
  
  // Wipe embeddings table
  console.log(`🗑️  Wiping embeddings table...`);
  const deleted = vectorDb.prepare('DELETE FROM embeddings').run().changes;
  console.log(`   Deleted ${deleted} embeddings\n`);
  
  // Get all notes
  console.log(`🔄 Rebuilding embeddings...`);
  const notes = notesDb.prepare('SELECT id, key, value FROM notes').all();
  
  // Dynamic import of embedding model
  const { pipeline } = await import('@xenova/transformers');
  const embedModel = instConfig.embedding?.model || 'Xenova/all-MiniLM-L6-v2';
  const dimension = instConfig.embedding?.dimension || 384;
  
  console.log(`   Model: ${embedModel}`);
  console.log(`   Dimension: ${dimension}\n`);
  
  const extractor = await pipeline('feature-extraction', embedModel);
  
  // Prepare insert statement
  const insertStmt = vectorDb.prepare(`
    INSERT INTO embeddings (note_id, key, embedding, dim)
    VALUES (?, ?, ?, ?)
  `);
  
  // Process notes in transaction
  const insert = vectorDb.transaction((notes) => {
    let indexed = 0;
    for (const note of notes) {
      try {
        // Generate embedding for value
        const output = await extractor(note.value, { pooling: 'mean', normalize: true });
        const embedding = Array.from(output.data);
        
        if (embedding.length !== dimension) {
          console.warn(`   ⚠️  Note ${note.id} dimension mismatch: ${embedding.length} != ${dimension}`);
          continue;
        }
        
        // Serialize embedding as JSON
        const embeddingJson = JSON.stringify(embedding);
        
        insertStmt.run(note.id, note.key, embeddingJson, dimension);
        indexed++;
        
        if (indexed % 10 === 0) {
          process.stdout.write(`\r   Indexed: ${indexed}/${notes.length}`);
        }
      } catch (err) {
        console.warn(`\n   ⚠️  Failed to index note ${note.id}:`, err.message);
      }
    }
    return indexed;
  });
  
  const indexed = insert(notes);
  console.log(`\n\n✅ Rebuild complete: ${indexed}/${noteCount} notes indexed`);
  
} catch (err) {
  console.error(`\n❌ Rebuild failed:`, err.message);
  console.error(err.stack);
  process.exit(1);
} finally {
  notesDb.close();
  vectorDb.close();
}

console.log(`\n🎉 Done! Restart server to use rebuilt index.`);
process.exit(0);
