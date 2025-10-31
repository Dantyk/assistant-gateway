// src/core/vector/vector-store.mjs
// Vector database store for semantic search

import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import { embeddingService } from '../embedding/embedding-service.mjs';
import { logger } from '../telemetry/logger.mjs';

// Module-scoped singleton for database connection
let _dbInstance = null;
let _dbPath = null;
let _initialized = false;

/**
 * Initialize vector store database with embeddings table
 * Uses singleton pattern to reuse connection for same dbPath
 */
function initVectorStore(dbPath, dimension = 384, modelName = 'unknown') {
  // Reuse existing connection if same path
  if (_dbInstance && _dbPath === dbPath) {
    try {
      // Test if connection is still alive
      _dbInstance.prepare('SELECT 1').get();
      return _dbInstance;
    } catch (error) {
      console.log('[vector-store] Connection closed, reinitializing...');
      _dbInstance = null;
      _dbPath = null;
      _initialized = false;
    }
  }
  
  // Create new connection
  const db = new Database(dbPath);
  
  // Cache singleton
  _dbInstance = db;
  _dbPath = dbPath;
  
  // Set performance pragmas only once (idempotent)
  if (!_initialized) {
    db.pragma('journal_mode = WAL');      // Write-Ahead Logging for better concurrency
    db.pragma('synchronous = NORMAL');    // Balance safety vs performance (safe on modern FS)
    db.pragma('cache_size = -64000');     // 64MB cache
    db.pragma('temp_store = MEMORY');     // Use memory for temp tables
    
    console.log('[vector-store] SQLite pragmas applied: WAL mode, synchronous=NORMAL');
    _initialized = true;
  }
  
  // Create embeddings table if not exists
  db.prepare(`
    CREATE TABLE IF NOT EXISTS embeddings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      note_key TEXT NOT NULL UNIQUE,
      embedding_json TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )
  `).run();
  
  // === IDEMPOTENT MIGRATION: Add meta columns if missing ===
  const tableInfo = db.prepare("PRAGMA table_info(embeddings)").all();
  const columnNames = tableInfo.map(col => col.name);
  
  if (!columnNames.includes('model')) {
    console.log('[vector-store] Migration: Adding column "model" to embeddings table');
    db.prepare('ALTER TABLE embeddings ADD COLUMN model TEXT').run();
    
    // Set default value for existing rows
    const defaultModel = modelName || 'unknown';
    db.prepare('UPDATE embeddings SET model = ? WHERE model IS NULL').run(defaultModel);
    console.log(`[vector-store] Migration: Set model="${defaultModel}" for ${db.changes} existing rows`);
  }
  
  if (!columnNames.includes('dim')) {
    console.log('[vector-store] Migration: Adding column "dim" to embeddings table');
    db.prepare('ALTER TABLE embeddings ADD COLUMN dim INTEGER').run();
    
    // Set default value for existing rows
    if (dimension) {
      db.prepare('UPDATE embeddings SET dim = ? WHERE dim IS NULL').run(dimension);
      console.log(`[vector-store] Migration: Set dim=${dimension} for ${db.changes} existing rows`);
    }
  }
  
  // Backfill created_at if NULL (legacy rows)
  const now = Math.floor(Date.now() / 1000);
  const backfilled = db.prepare('UPDATE embeddings SET created_at = ? WHERE created_at IS NULL').run(now);
  if (backfilled.changes > 0) {
    console.log(`[vector-store] Migration: Backfilled created_at for ${backfilled.changes} rows`);
  }
  
  // === DIMENSION GUARD: Detect model/dimension mismatch ===
  const storedDimRow = db.prepare('SELECT DISTINCT dim FROM embeddings WHERE dim IS NOT NULL LIMIT 1').get();
  const storedDim = storedDimRow?.dim;
  
  if (storedDim && storedDim !== dimension) {
    const error = [
      `Vector dimension mismatch: Database contains ${storedDim}-dimensional vectors, but config expects ${dimension}.`,
      `Model: ${modelName}`,
      ``,
      `Remediation options:`,
      `1. Delete DB and reindex: rm ${dbPath} && restart server`,
      `2. Run reindex via API: POST /api/assistant { "input": "reindex vectors" }`,
      `3. Update config to match stored dimension: ${dimension} → ${storedDim}`
    ].join('\n');
    
    logger.error('Vector store: Dimension mismatch detected', {
      storedDimension: storedDim,
      expectedDimension: dimension,
      model: modelName,
      dbPath
    });
    throw new Error(error);
  }
  
  logger.info('Vector store: Initialized', {
    model: modelName,
    dimension,
    storedDimension: storedDim || 'none (empty DB)',
    dbPath
  });
  
  // Create index for faster lookups
  db.prepare(`
    CREATE INDEX IF NOT EXISTS idx_embeddings_note_key 
    ON embeddings(note_key)
  `).run();
  
  // Store config metadata
  db.prepare(`
    CREATE TABLE IF NOT EXISTS vector_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `).run();
  
  // Store dimension and model info
  db.prepare(`
    INSERT OR REPLACE INTO vector_config (key, value) 
    VALUES ('dimension', ?), ('model', ?), ('initialized', datetime('now'))
  `).run(String(dimension), modelName);
  
  return db;
}

/**
 * Cosine similarity between two vectors
 */
function cosineSimilarity(a, b) {
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  
  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Add or update embedding for a note
 */
async function upsertEmbedding(db, noteKey, text, semanticConfig) {
  try {
    // Generate embedding
    const embedding = await embeddingService.generateQueryEmbedding(text, semanticConfig);
    
    if (!embedding || embedding.length === 0) {
      console.warn(`[vector-store] Failed to generate embedding for: ${noteKey}`);
      return false;
    }
    
    const embeddingJson = JSON.stringify(embedding);
    const now = Math.floor(Date.now() / 1000);
    const model = semanticConfig?.embedding_model || 'unknown';
    const dim = embedding.length;
    
    // Upsert embedding with meta fields
    db.prepare(`
      INSERT INTO embeddings (note_key, embedding_json, text, model, dim, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(note_key) DO UPDATE SET
        embedding_json = excluded.embedding_json,
        text = excluded.text,
        model = excluded.model,
        dim = excluded.dim,
        updated_at = excluded.updated_at
    `).run(noteKey, embeddingJson, text, model, dim, now, now);
    
    console.log(`[vector-store] Embedding updated for: ${noteKey} (model=${model}, dim=${dim})`);
    return true;
  } catch (error) {
    console.error(`[vector-store] Error upserting embedding for ${noteKey}:`, error.message);
    return false;
  }
}

/**
 * Delete embedding for a note
 */
function deleteEmbedding(db, noteKey) {
  db.prepare('DELETE FROM embeddings WHERE note_key = ?').run(noteKey);
  console.log(`[vector-store] Embedding deleted for: ${noteKey}`);
}

/**
 * Search for similar notes using vector similarity
 */
async function vectorSearch(db, queryText, semanticConfig, topK = 10, minScore = 0.5) {
  try {
    // Generate query embedding
    const queryEmbedding = await embeddingService.generateQueryEmbedding(queryText, semanticConfig);
    
    if (!queryEmbedding || queryEmbedding.length === 0) {
      console.warn('[vector-store] Failed to generate query embedding');
      return [];
    }
    
    // Get all embeddings from database
    const rows = db.prepare('SELECT note_key, embedding_json, text FROM embeddings').all();
    console.log(`[vector-store] Searching ${rows.length} embeddings for: "${queryText}" (minScore: ${minScore})`);
    
    // Calculate similarity scores
    const results = [];
    for (const row of rows) {
      const embedding = JSON.parse(row.embedding_json);
      const score = cosineSimilarity(queryEmbedding, embedding);
      
      console.log(`[vector-store]   ${row.note_key}: ${score.toFixed(4)}`);
      
      if (score >= minScore) {
        results.push({
          note_key: row.note_key,
          text: row.text,
          score: score
        });
      }
    }
    
    console.log(`[vector-store] Found ${results.length} results above threshold ${minScore}`);
    
    // Sort by score descending and take top K
    results.sort((a, b) => b.score - a.score);
    return results.slice(0, topK);
    
  } catch (error) {
    console.error('[vector-store] Vector search error:', error.message);
    return [];
  }
}

/**
 * Reindex all notes from notes database
 */
async function reindexAllNotes(vectorDb, notesDb, notesTable, semanticConfig) {
  console.log('[vector-store] Starting full reindex...');
  
  const startTime = Date.now();
  let indexed = 0;
  let failed = 0;
  
  // Get all notes
  const notes = notesDb.prepare(`SELECT key, value FROM ${notesTable}`).all();
  
  for (const note of notes) {
    try {
      // Combine key and value for embedding text
      const text = `${note.key} ${note.value}`;
      const success = await upsertEmbedding(vectorDb, note.key, text, semanticConfig);
      
      if (success) {
        indexed++;
      } else {
        failed++;
      }
    } catch (error) {
      console.error(`[vector-store] Failed to index ${note.key}:`, error.message);
      failed++;
    }
  }
  
  const duration = ((Date.now() - startTime) / 1000).toFixed(2);
  console.log(`[vector-store] Reindex complete: ${indexed} indexed, ${failed} failed in ${duration}s`);
  
  return { indexed, failed, duration };
}

/**
 * Get vector store stats
 */
function getVectorStats(db) {
  const count = db.prepare('SELECT COUNT(*) as count FROM embeddings').get();
  const config = db.prepare('SELECT key, value FROM vector_config').all();
  
  return {
    total_embeddings: count.count,
    config: Object.fromEntries(config.map(r => [r.key, r.value]))
  };
}

/**
 * Health check for vector store database
 * @param {Database} db - SQLite database instance
 * @returns {object} { ok: boolean, error?: string, stats?: object }
 */
function healthCheck(db) {
  try {
    // Check database connectivity
    const result = db.prepare('SELECT 1 as ok').get();
    if (result?.ok !== 1) {
      return { ok: false, error: 'Database query failed' };
    }
    
    // Check table exists
    const tableCheck = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='embeddings'"
    ).get();
    if (!tableCheck) {
      return { ok: false, error: 'Embeddings table not found' };
    }
    
    // Get basic stats
    const stats = getVectorStats(db);
    
    // Check WAL mode
    const walMode = db.pragma('journal_mode', { simple: true });
    
    return {
      ok: true,
      stats,
      journal_mode: walMode,
      timestamp: Date.now()
    };
  } catch (err) {
    return {
      ok: false,
      error: String(err.message || err),
      timestamp: Date.now()
    };
  }
}

export {
  initVectorStore,
  upsertEmbedding,
  deleteEmbedding,
  vectorSearch,
  reindexAllNotes,
  getVectorStats,
  healthCheck,
  cosineSimilarity
};
