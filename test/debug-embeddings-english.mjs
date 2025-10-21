#!/usr/bin/env node
// debug-embeddings-english.mjs
// Test with English text

import { embeddingService } from './src/core/embedding/embedding-service.mjs';

const semanticConfig = {
  provider: 'local',
  embedding_model: 'all-MiniLM-L6-v2',
  models_dir: './models'
};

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

console.log('=== ENGLISH TESTS ===\n');

const eng1 = 'David phone';
const eng2 = 'David devices';
const eng3 = 'OpenHAB rule';

const emb_eng1 = await embeddingService.generateQueryEmbedding(eng1, semanticConfig);
const emb_eng2 = await embeddingService.generateQueryEmbedding(eng2, semanticConfig);
const emb_eng3 = await embeddingService.generateQueryEmbedding(eng3, semanticConfig);

console.log(`"${eng1}" vs "${eng2}": ${cosineSimilarity(emb_eng1, emb_eng2).toFixed(6)}`);
console.log(`"${eng1}" vs "${eng3}": ${cosineSimilarity(emb_eng1, emb_eng3).toFixed(6)}`);
console.log(`"${eng2}" vs "${eng3}": ${cosineSimilarity(emb_eng2, emb_eng3).toFixed(6)}`);

console.log('\n=== SAME WORD TESTS ===\n');

const same1 = 'David';
const same2 = 'David';

const emb_same1 = await embeddingService.generateQueryEmbedding(same1, semanticConfig);
const emb_same2 = await embeddingService.generateQueryEmbedding(same2, semanticConfig);

console.log(`"${same1}" vs "${same2}": ${cosineSimilarity(emb_same1, emb_same2).toFixed(6)}`);

console.log('\n=== SEMANTIC SIMILARITY TESTS ===\n');

const cat1 = 'cat';
const cat2 = 'kitten';
const dog = 'dog';
const car = 'automobile';

const emb_cat1 = await embeddingService.generateQueryEmbedding(cat1, semanticConfig);
const emb_cat2 = await embeddingService.generateQueryEmbedding(cat2, semanticConfig);
const emb_dog = await embeddingService.generateQueryEmbedding(dog, semanticConfig);
const emb_car = await embeddingService.generateQueryEmbedding(car, semanticConfig);

console.log(`"${cat1}" vs "${cat2}": ${cosineSimilarity(emb_cat1, emb_cat2).toFixed(6)}`);
console.log(`"${cat1}" vs "${dog}": ${cosineSimilarity(emb_cat1, emb_dog).toFixed(6)}`);
console.log(`"${cat1}" vs "${car}": ${cosineSimilarity(emb_cat1, emb_car).toFixed(6)}`);
