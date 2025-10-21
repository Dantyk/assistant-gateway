#!/usr/bin/env node
// test-vector-search.mjs
// Test vector search functionality

import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { embeddingService } from './src/core/embedding/embedding-service.mjs';
import { 
  initVectorStore, 
  upsertEmbedding, 
  vectorSearch,
  getVectorStats,
  reindexAllNotes
} from './src/core/vector/vector-store.mjs';
import Database from 'better-sqlite3';

const testDbPath = './test-vectors.db';
const notesDbPath = './instances/notes/global_notes/notes.db';

// Check if OPENAI_API_KEY is loaded
if (process.env.OPENAI_API_KEY) {
  console.log('✅ OpenAI API key loaded');
} else {
  console.warn('⚠️  OpenAI API key not found, tests may fail');
}

// Clean up old test database
if (fs.existsSync(testDbPath)) {
  fs.unlinkSync(testDbPath);
  console.log('🧹 Cleaned up old test database');
}

const semanticConfig = {
  provider: 'openai',
  embedding_model: 'text-embedding-3-small'
};

console.log('\n📦 Test 1: Initialize vector store');
const vectorDb = initVectorStore(testDbPath, 1536);
console.log('✅ Vector store initialized');

console.log('\n📦 Test 2: Add test embeddings');
await upsertEmbedding(vectorDb, 'test:device_1', 'Davidov mobil Samsung Galaxy', semanticConfig);
await upsertEmbedding(vectorDb, 'test:device_2', 'Davidov notebook ASUS VivoBook', semanticConfig);
await upsertEmbedding(vectorDb, 'test:device_3', 'Terezin tablet iPad', semanticConfig);
await upsertEmbedding(vectorDb, 'test:note_1', 'OpenHAB pravidlo pre svetlá v obývačke', semanticConfig);
console.log('✅ Test embeddings added');

console.log('\n📦 Test 3: Check stats');
const stats = getVectorStats(vectorDb);
console.log('Stats:', stats);

console.log('\n📦 Test 4: Vector search for "David zariadenia"');
const results1 = await vectorSearch(vectorDb, 'David zariadenia', semanticConfig, 10, 0.3);
console.log('Results:', results1);

console.log('\n📦 Test 5: Vector search for "notebook"');
const results2 = await vectorSearch(vectorDb, 'notebook', semanticConfig, 10, 0.3);
console.log('Results:', results2);

console.log('\n📦 Test 6: Vector search for "OpenHAB"');
const results3 = await vectorSearch(vectorDb, 'OpenHAB', semanticConfig, 10, 0.3);
console.log('Results:', results3);

// Test reindexing with real notes database
if (fs.existsSync(notesDbPath)) {
  console.log('\n📦 Test 7: Reindex real notes database');
  const notesDb = new Database(notesDbPath);
  const reindexStats = await reindexAllNotes(vectorDb, notesDb, 'notes', semanticConfig);
  console.log('Reindex stats:', reindexStats);
  notesDb.close();
  
  console.log('\n📦 Test 8: Search real notes for "David"');
  const realResults = await vectorSearch(vectorDb, 'David zariadenia', semanticConfig, 5, 0.3);
  console.log('Real notes results:', realResults);
} else {
  console.log('\n⚠️  Skipping real notes test - database not found');
}

vectorDb.close();
console.log('\n✅ All tests complete!');
