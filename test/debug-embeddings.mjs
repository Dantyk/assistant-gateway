#!/usr/bin/env node
// debug-embeddings.mjs
// Debug embedding values

import { embeddingService } from './src/core/embedding/embedding-service.mjs';

const semanticConfig = {
  provider: 'local',
  embedding_model: 'all-MiniLM-L6-v2',
  models_dir: './models'
};

console.log('Testing embedding generation...\n');

// Test simple texts
const text1 = 'Davidov mobil';
const text2 = 'David zariadenia';
const text3 = 'OpenHAB pravidlo';

console.log('Generating embeddings...');
const emb1 = await embeddingService.generateQueryEmbedding(text1, semanticConfig);
const emb2 = await embeddingService.generateQueryEmbedding(text2, semanticConfig);
const emb3 = await embeddingService.generateQueryEmbedding(text3, semanticConfig);

console.log(`\nEmbedding 1 ("${text1}"):`);
console.log('  Length:', emb1.length);
console.log('  First 10 values:', emb1.slice(0, 10));
console.log('  Min:', Math.min(...emb1));
console.log('  Max:', Math.max(...emb1));

console.log(`\nEmbedding 2 ("${text2}"):`);
console.log('  Length:', emb2.length);
console.log('  First 10 values:', emb2.slice(0, 10));
console.log('  Min:', Math.min(...emb2));
console.log('  Max:', Math.max(...emb2));

// Calculate cosine similarity manually
function cosineSimilarity(a, b) {
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  
  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  
  const similarity = dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
  return similarity;
}

console.log('\n--- Similarity calculations ---');
console.log(`Similarity between "${text1}" and "${text2}": ${cosineSimilarity(emb1, emb2).toFixed(6)}`);
console.log(`Similarity between "${text1}" and "${text3}": ${cosineSimilarity(emb1, emb3).toFixed(6)}`);
console.log(`Similarity between "${text2}" and "${text3}": ${cosineSimilarity(emb2, emb3).toFixed(6)}`);

// Check if embeddings are normalized
const norm1 = Math.sqrt(emb1.reduce((sum, val) => sum + val*val, 0));
const norm2 = Math.sqrt(emb2.reduce((sum, val) => sum + val*val, 0));
console.log('\n--- Vector norms ---');
console.log(`Norm of emb1: ${norm1.toFixed(6)}`);
console.log(`Norm of emb2: ${norm2.toFixed(6)}`);
console.log('(Normalized vectors have norm = 1.0)');
