/**
 * Worker thread for isolated adapter execution
 * Runs adapter.handle() in separate thread with timeout protection
 */

import { parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

async function main() {
  try {
    const { modulePath, job } = workerData;
    
    if (!modulePath || !job) {
      throw new Error('Missing modulePath or job in workerData');
    }
    
    // Resolve absolute path
    const absPath = path.isAbsolute(modulePath) 
      ? modulePath 
      : path.resolve(process.cwd(), modulePath);
    
    // Dynamic import adapter module
    const adapter = await import(absPath);
    
    if (typeof adapter.handle !== 'function') {
      throw new Error(`Adapter ${modulePath} missing handle() function`);
    }
    
    // Execute adapter with job context
    const result = await adapter.handle(job.ctx);
    
    // Send success result back to main thread
    parentPort.postMessage({ 
      ok: true, 
      result 
    });
    
  } catch (err) {
    // Send error back to main thread
    parentPort.postMessage({ 
      ok: false, 
      error: {
        message: String(err.message || err),
        stack: err.stack,
        code: err.code,
        name: err.name
      }
    });
  }
}

main();
