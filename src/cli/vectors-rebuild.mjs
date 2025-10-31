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

// Try to get paths from storage section first, then fall back to connection/semantic
let notesDbPath = instConfig.storage?.notes_db;
let vectorDbPath = instConfig.storage?.vector_db;

// Fallback: parse from connection.dsn and semantic.index_path
if (!notesDbPath && instConfig.connection?.dsn) {
  // Extract path from DSN like "file:./notes.db?mode=rwc"
  const dsnMatch = instConfig.connection.dsn.match(/file:([^?]+)/);
  if (dsnMatch) {
    // Remove ./ prefix and prepend data/instances/
    notesDbPath = dsnMatch[1].replace(/^\.\//, '');
    notesDbPath = path.join('data/instances', notesDbPath);
  }
}

if (!vectorDbPath && instConfig.semantic?.index_path) {
  // Remove ./ prefix and prepend data/instances/
  vectorDbPath = instConfig.semantic.index_path.replace(/^\.\//, '');
  vectorDbPath = path.join('data/instances', vectorDbPath);
}

// Resolve to absolute paths (relative to workspace root, not config dir)
if (notesDbPath && !path.isAbsolute(notesDbPath)) {
  notesDbPath = path.resolve(base, notesDbPath);
}
if (vectorDbPath && !path.isAbsolute(vectorDbPath)) {
  vectorDbPath = path.resolve(base, vectorDbPath);
}

if (!notesDbPath || !vectorDbPath) {
  console.error(`❌ Instance config missing storage paths`);
  console.error(`   Could not find notes DB or vector DB paths in config`);
  console.error(`   Tried: storage.notes_db, connection.dsn, semantic.index_path`);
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
  
  // Initialize vector DB schema (idempotent - creates table if not exists)
  vectorDb.prepare(`
    CREATE TABLE IF NOT EXISTS embeddings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      note_key TEXT NOT NULL UNIQUE,
      embedding_json TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      model TEXT,
      dimension INTEGER
    )
  `).run();
  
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
  
  // Get embedding configuration
  const embedModel = instConfig.semantic?.embedding_model || instConfig.embedding?.model || 'Xenova/all-MiniLM-L6-v2';
  const dimension = instConfig.semantic?.vector_search?.dimension || instConfig.embedding?.dimension || 384;
  
  console.log(`   Model: ${embedModel}`);
  console.log(`   Dimension: ${dimension}\n`);
  
  // Check if using OpenAI embeddings
  if (instConfig.semantic?.provider === 'openai') {
    console.error(`❌ This tool only supports local embeddings (@xenova/transformers)`);
    console.error(`   Your config uses provider: openai with model: ${embedModel}`);
    console.error(`   Please use the API endpoint to reindex: POST /api/assistant { "input": "reindex vectors" }`);
    process.exit(1);
  }
  
  // Dynamic import of embedding model
  const { pipeline } = await import('@xenova/transformers');
  
  const extractor = await pipeline('feature-extraction', embedModel);
  
  // Generate embeddings for all notes first (async work outside transaction)
  console.log(`   Generating embeddings...`);
  const embeddings = [];
  
  for (let i = 0; i < notes.length; i++) {
    const note = notes[i];
    try {
      const output = await extractor(note.value, { pooling: 'mean', normalize: true });
      const embedding = Array.from(output.data);
      
      if (embedding.length !== dimension) {
        console.warn(`\n   ⚠️  Note ${note.id} dimension mismatch: ${embedding.length} != ${dimension}`);
        continue;
      }
      
      embeddings.push({
        noteId: note.id,
        key: note.key,
        embedding: JSON.stringify(embedding),
        dimension
      });
      
      if ((i + 1) % 10 === 0) {
        process.stdout.write(`\r   Generated: ${i + 1}/${notes.length}`);
      }
    } catch (err) {
      console.warn(`\n   ⚠️  Failed to generate embedding for note ${note.id}:`, err.message);
    }
  }
  
  console.log(`\n\n   Inserting ${embeddings.length} embeddings into DB...`);
  
  // Prepare insert statement
  const insertStmt = vectorDb.prepare(`
    INSERT INTO embeddings (note_id, key, embedding, dim)
    VALUES (?, ?, ?, ?)
  `);
  
  // Insert embeddings in transaction (synchronous)
  const insert = vectorDb.transaction((embeddings) => {
    for (const emb of embeddings) {
      insertStmt.run(emb.noteId, emb.key, emb.embedding, emb.dimension);
    }
    return embeddings.length;
  });
  
  const indexed = insert(embeddings);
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
