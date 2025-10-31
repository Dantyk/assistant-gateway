/**
 * Worker thread pool and queue manager
 * Per-instance concurrency control with timeout protection
 */

import { Worker } from 'node:worker_threads';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Pool state per instance: { concurrency, inFlight, queue: [] }
const pools = new Map();

/**
 * Configure worker pool for an instance
 * @param {string} instanceId - Instance identifier
 * @param {Object} config - Pool configuration
 * @param {number} config.concurrency - Max concurrent workers (default: 2)
 */
export function configurePool(instanceId, { concurrency = 2 } = {}) {
  if (!pools.has(instanceId)) {
    pools.set(instanceId, { 
      concurrency, 
      inFlight: 0, 
      queue: [] 
    });
  }
  return pools.get(instanceId);
}

/**
 * Get pool stats for monitoring
 * @param {string} instanceId - Instance identifier
 * @returns {Object} Stats: {concurrency, inFlight, queued}
 */
export function getPoolStats(instanceId) {
  const pool = pools.get(instanceId);
  if (!pool) return null;
  
  return {
    concurrency: pool.concurrency,
    inFlight: pool.inFlight,
    queued: pool.queue.length
  };
}

/**
 * Spawn a worker and execute job with timeout
 * @param {string} modulePath - Path to adapter module
 * @param {Object} job - Job data to pass to worker
 * @param {number} timeoutMs - Timeout in milliseconds
 * @returns {Promise<Object>} Worker result
 * @private
 */
function spawnJob(modulePath, job, timeoutMs = 15000) {
  return new Promise((resolve) => {
    const workerPath = path.resolve(__dirname, '../../workers/adapter-worker.mjs');
    
    let w;
    try {
      w = new Worker(workerPath, { 
        workerData: { modulePath, job } 
      });
    } catch (err) {
      return resolve({ 
        ok: false, 
        error: { 
          code: 'WORKER_SPAWN_ERROR', 
          message: `Failed to spawn worker: ${err.message}` 
        }
      });
    }
    
    let settled = false;
    
    // Timeout handler
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      
      try {
        w.terminate();
      } catch {}
      
      resolve({ 
        ok: false, 
        error: { 
          code: 'TIMEOUT', 
          message: `Worker timeout after ${timeoutMs}ms` 
        }
      });
    }, timeoutMs);
    
    // Success handler
    w.on('message', (msg) => {
      if (settled) return;
      settled = true;
      
      clearTimeout(timeout);
      resolve(msg);
    });
    
    // Error handler
    w.on('error', (err) => {
      if (settled) return;
      settled = true;
      
      clearTimeout(timeout);
      resolve({ 
        ok: false, 
        error: { 
          code: 'WORKER_ERROR', 
          message: String(err.message || err),
          stack: err.stack
        }
      });
    });
    
    // Exit handler
    w.on('exit', (code) => {
      if (settled) return;
      settled = true;
      
      clearTimeout(timeout);
      
      if (code !== 0) {
        resolve({ 
          ok: false, 
          error: { 
            code: 'WORKER_EXIT', 
            message: `Worker exited with code ${code}` 
          }
        });
      }
    });
  });
}

/**
 * Execute adapter in worker thread with concurrency control
 * @param {string} instanceId - Instance identifier
 * @param {string} modulePath - Path to adapter module (relative or absolute)
 * @param {Object} job - Job context {ctx: {instanceId, op, args, ...}}
 * @param {Object} opts - Options
 * @param {number} opts.timeoutMs - Timeout in milliseconds (default: 15000)
 * @returns {Promise<Object>} Result: {ok, result} or {ok: false, error}
 */
export async function runAdapter(instanceId, modulePath, job, opts = {}) {
  // Ensure pool exists
  configurePool(instanceId, opts);
  const pool = pools.get(instanceId);
  
  return new Promise((resolve) => {
    const task = async () => {
      pool.inFlight++;
      
      try {
        const timeoutMs = opts.timeoutMs || 15000;
        const result = await spawnJob(modulePath, job, timeoutMs);
        resolve(result);
      } catch (err) {
        resolve({
          ok: false,
          error: {
            code: 'RUNNER_ERROR',
            message: String(err.message || err)
          }
        });
      } finally {
        pool.inFlight--;
        
        // Process next queued task
        const next = pool.queue.shift();
        if (next) {
          next();
        }
      }
    };
    
    // Execute immediately if under concurrency limit
    if (pool.inFlight < pool.concurrency) {
      task();
    } else {
      // Queue for later
      pool.queue.push(task);
    }
  });
}

/**
 * Clear all pools (for testing/shutdown)
 */
export function clearPools() {
  pools.clear();
}
