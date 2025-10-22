import fs from 'node:fs';
import path from 'node:path';
import OpenAI from 'openai';

// Global cache for loaded local models
const modelCache = new Map();

/**
 * Download and cache a local embedding model
 */
async function downloadLocalModel(modelName, modelsDir = './models') {
  if (modelCache.has(modelName)) {
    return modelCache.get(modelName);
  }

  // Always resolve models directory relative to project root, not current working directory
  let resolvedModelsDir;
  if (path.isAbsolute(modelsDir)) {
    resolvedModelsDir = modelsDir;
  } else {
    // Find project root (where package.json is located)
    let currentDir = process.cwd();
    while (currentDir !== path.dirname(currentDir)) {
      if (fs.existsSync(path.join(currentDir, 'package.json'))) {
        resolvedModelsDir = path.resolve(currentDir, modelsDir);
        break;
      }
      currentDir = path.dirname(currentDir);
    }
    
    // Fallback to current working directory if package.json not found
    if (!resolvedModelsDir) {
      resolvedModelsDir = path.resolve(modelsDir);
    }
  }

  const modelPath = path.join(resolvedModelsDir, modelName);
  
  // Create models directory if it doesn't exist
  if (!fs.existsSync(resolvedModelsDir)) {
    fs.mkdirSync(resolvedModelsDir, { recursive: true });
  }

  let model;

  // Check if model already exists on disk
  if (fs.existsSync(modelPath)) {
    console.log(`[embedding] Loading cached model: ${modelName}`);
    try {
      // For now, we'll use a simple placeholder for local model loading
      // In a real implementation, you'd use libraries like @tensorflow/tfjs-node
      // or similar for actual model loading
      model = { name: modelName, path: modelPath, type: 'local' };
    } catch (error) {
      console.error(`[embedding] Failed to load cached model ${modelName}:`, error);
      throw error;
    }
  } else {
    console.log(`[embedding] Downloading model: ${modelName}`);
    
    // Placeholder for model download logic
    // In a real implementation, you would:
    // 1. Download from HuggingFace Hub or similar
    // 2. Save to modelPath
    // 3. Load the model
    
    // Create model directory and placeholder file
    fs.mkdirSync(modelPath, { recursive: true });
    fs.writeFileSync(path.join(modelPath, 'model.json'), JSON.stringify({
      name: modelName,
      downloaded: new Date().toISOString(),
      type: 'sentence-transformer'
    }));
    
    model = { name: modelName, path: modelPath, type: 'local' };
  }

  modelCache.set(modelName, model);
  return model;
}

/**
 * Generate embeddings using local model with transformers.js
 */
async function generateLocalEmbeddings(model, texts) {
  console.log(`[embedding] Generating embeddings with local model: ${model.name}`);
  
  // Lazy-load transformers.js
  const { pipeline } = await import('@xenova/transformers');
  
  // Create or reuse pipeline for feature extraction
  if (!model.pipeline) {
    console.log(`[embedding] Loading transformers pipeline for: ${model.name}`);
    
    // Determine HuggingFace model path
    // sentence-transformers models use "sentence-transformers/" prefix
    // Other models (like Alibaba-NLP) use direct path
    const hfModelPath = model.name.startsWith('sentence-transformers/') 
      ? model.name 
      : (model.name.includes('/') ? model.name : `sentence-transformers/${model.name}`);
    
    model.pipeline = await pipeline('feature-extraction', hfModelPath, {
      cache_dir: path.dirname(model.path)  // Use parent dir for caching
    });
  }
  
  // Generate embeddings
  const output = await model.pipeline(texts, { pooling: 'mean', normalize: true });
  
  // Convert to array format
  return output.tolist();
}

/**
 * Generate embeddings using OpenAI
 */
async function generateOpenAIEmbeddings(apiKey, model, texts) {
  const openai = new OpenAI({ apiKey });
  const resp = await openai.embeddings.create({ model, input: texts });
  return resp.data.map(d => d.embedding);
}

/**
 * Normalize vector to unit length
 */
function normalize(vec) {
  let sum = 0;
  for (const v of vec) sum += v * v;
  const n = Math.sqrt(sum) || 1;
  return vec.map(v => v / n);
}

/**
 * Calculate cosine similarity between two vectors
 */
function cosineSimilarity(a, b) {
  if (a.length !== b.length) throw new Error('Vector dimensions must match');
  
  let dot = 0;
  let normA = 0;
  let normB = 0;
  
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  
  const magnitude = Math.sqrt(normA) * Math.sqrt(normB);
  return magnitude === 0 ? 0 : dot / magnitude;
}

/**
 * Main embedding service class
 */
export class EmbeddingService {
  constructor(config = {}) {
    this.config = config;
  }

  /**
   * Generate embeddings based on configuration
   */
  async generateEmbeddings(texts, semanticConfig) {
    if (!texts || texts.length === 0) return [];
    
    const provider = semanticConfig?.provider || 'openai';
    
    if (provider === 'openai') {
      const apiKey = process.env.OPENAI_API_KEY;
      if (!apiKey) {
        throw new Error('OPENAI_API_KEY environment variable is required for OpenAI embeddings');
      }
      
      const model = semanticConfig?.embedding_model || 'text-embedding-3-small';
      const embeddings = await generateOpenAIEmbeddings(apiKey, model, texts);
      return embeddings.map(normalize);
      
    } else if (provider === 'local') {
      const modelName = semanticConfig?.embedding_model || 'all-MiniLM-L6-v2';
      const modelsDir = semanticConfig?.models_dir || './models';
      
      const model = await downloadLocalModel(modelName, modelsDir);
      const embeddings = await generateLocalEmbeddings(model, texts);
      return embeddings.map(normalize);
      
    } else {
      throw new Error(`Unsupported embedding provider: ${provider}`);
    }
  }

  /**
   * Generate single query embedding
   */
  async generateQueryEmbedding(text, semanticConfig) {
    const embeddings = await this.generateEmbeddings([text], semanticConfig);
    return embeddings[0];
  }

  /**
   * Find most similar candidates using embeddings
   */
  async findSimilarCandidates(queryText, candidates, semanticConfig, threshold = 0.6) {
    if (!candidates || candidates.length === 0) return [];
    
    try {
      // Generate query embedding
      const queryEmbedding = await this.generateQueryEmbedding(queryText, semanticConfig);
      
      // Generate embeddings for all candidate examples
      const candidateTexts = [];
      const candidateMapping = [];
      
      for (let i = 0; i < candidates.length; i++) {
        const candidate = candidates[i];
        const examples = candidate.examples || [];
        
        for (const example of examples) {
          candidateTexts.push(example);
          candidateMapping.push(i);
        }
      }
      
      if (candidateTexts.length === 0) return [];
      
      const candidateEmbeddings = await this.generateEmbeddings(candidateTexts, semanticConfig);
      
      // Calculate similarities
      const scores = new Map();
      
      for (let i = 0; i < candidateEmbeddings.length; i++) {
        const candidateIndex = candidateMapping[i];
        const similarity = cosineSimilarity(queryEmbedding, candidateEmbeddings[i]);
        
        const key = candidates[candidateIndex].domain || candidates[candidateIndex].instance;
        const currentScore = scores.get(key) || 0;
        scores.set(key, Math.max(currentScore, similarity));
      }
      
      // Return sorted results above threshold
      return Array.from(scores.entries())
        .map(([key, score]) => ({ key, score }))
        .filter(result => result.score >= threshold)
        .sort((a, b) => b.score - a.score);
        
    } catch (error) {
      console.error('[embedding] Error in findSimilarCandidates:', error);
      return [];
    }
  }
}

// Export singleton instance
export const embeddingService = new EmbeddingService();