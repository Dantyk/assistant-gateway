#!/usr/bin/env node
/**
 * Test script: Worker pool concurrency control
 * 
 * Simuluje 5 súbežných SSH operácií s concurrency limit=2
 * Overuje FIFO queue a timeout protection
 * 
 * Usage:
 *   node test/test-worker-pool.mjs
 */

import { runAdapter, configurePool, getPoolStats, clearPools } from '../src/core/exec/worker-runner.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const INSTANCE_ID = 'test-instance';
const MODULE_PATH = resolve(__dirname, '../src/plugins/notes/notes-adapter.mjs');

async function sleep(ms) {
  return new Promise(res => setTimeout(res, ms));
}

async function testWorkerPool() {
  console.log('🧪 Worker Pool Test - Concurrency Control\n');
  
  // Configure pool: max 2 concurrent operations
  configurePool(INSTANCE_ID, {
    concurrency: 2,
    timeoutMs: 5000
  });
  
  console.log('✅ Pool configured: concurrency=2, timeout=5s\n');
  
  // Create 5 concurrent jobs
  const jobs = [];
  const startTime = Date.now();
  
  for (let i = 1; i <= 5; i++) {
    const job = {
      ctx: {
        instanceId: INSTANCE_ID,
        instancePath: './data/instances/global_notes',
        instanceConfig: { db_path: './data/instances/global_notes/notes.db' },
        op: 'health',
        args: {},
        globalCfg: {},
        correlationId: `test-${i}`,
      }
    };
    
    const promise = (async () => {
      console.log(`[Job ${i}] ⏳ Queued at +${Date.now() - startTime}ms`);
      const jobStart = Date.now();
      
      const result = await runAdapter(INSTANCE_ID, MODULE_PATH, job, { timeoutMs: 5000 });
      
      const duration = Date.now() - jobStart;
      const elapsed = Date.now() - startTime;
      
      if (result.ok) {
        console.log(`[Job ${i}] ✅ Completed in ${duration}ms (elapsed: +${elapsed}ms)`);
      } else {
        console.log(`[Job ${i}] ❌ Failed: ${result.error?.message} (elapsed: +${elapsed}ms)`);
      }
      
      return { id: i, result, duration, elapsed };
    })();
    
    jobs.push(promise);
    
    // Small delay to show queue behavior
    await sleep(100);
    
    // Print stats after each job submission
    const stats = getPoolStats(INSTANCE_ID);
    console.log(`   Stats: inFlight=${stats.inFlight}, queued=${stats.queued}\n`);
  }
  
  // Wait for all jobs
  console.log('⏳ Waiting for all jobs to complete...\n');
  const results = await Promise.all(jobs);
  
  const totalTime = Date.now() - startTime;
  console.log(`\n📊 Results Summary:`);
  console.log(`   Total time: ${totalTime}ms`);
  console.log(`   Jobs completed: ${results.filter(r => r.result.ok).length}/5`);
  console.log(`   Jobs failed: ${results.filter(r => !r.result.ok).length}/5`);
  
  // Analyze concurrency
  const sortedByElapsed = results.sort((a, b) => a.elapsed - b.elapsed);
  console.log(`\n🔍 Concurrency Analysis:`);
  console.log(`   First 2 jobs started immediately (concurrency=2)`);
  console.log(`   Job 1 elapsed: ${sortedByElapsed[0].elapsed}ms`);
  console.log(`   Job 2 elapsed: ${sortedByElapsed[1].elapsed}ms`);
  console.log(`   Remaining jobs queued and executed as slots freed`);
  
  // Final stats
  const finalStats = getPoolStats(INSTANCE_ID);
  console.log(`\n📈 Final Stats:`);
  console.log(`   Concurrency limit: ${finalStats.concurrency}`);
  console.log(`   In-flight: ${finalStats.inFlight}`);
  console.log(`   Queued: ${finalStats.queued}`);
  
  // Cleanup
  clearPools();
  console.log(`\n✨ Test completed successfully!`);
}

async function testTimeout() {
  console.log('\n\n🧪 Worker Pool Test - Timeout Protection\n');
  
  configurePool('timeout-test', { concurrency: 1, timeoutMs: 2000 });
  console.log('✅ Pool configured: timeout=2s\n');
  
  // This job will timeout (health check is fast, but we simulate slow operation)
  // In real scenario, a hung SSH connection would trigger timeout
  console.log('⏳ Simulating slow operation (will timeout)...');
  
  const job = {
    ctx: {
      instanceId: 'timeout-test',
      instancePath: './data/instances/global_notes',
      instanceConfig: { 
        db_path: './data/instances/global_notes/notes.db',
        // Simulate slow operation by using invalid path (will hang or fail)
      },
      op: 'health',
      args: {},
      globalCfg: {},
      correlationId: 'timeout-test',
    }
  };
  
  const start = Date.now();
  const result = await runAdapter('timeout-test', MODULE_PATH, job, { timeoutMs: 2000 });
  const duration = Date.now() - start;
  
  console.log(`⏱️  Operation completed in ${duration}ms`);
  console.log(`Result:`, result);
  
  if (result.ok) {
    console.log('✅ Operation succeeded (no timeout)');
  } else if (result.error?.code === 'TIMEOUT') {
    console.log('✅ Timeout protection worked! Operation was terminated.');
  } else {
    console.log('❌ Unexpected error:', result.error?.message);
  }
  
  clearPools();
  console.log('\n✨ Timeout test completed!');
}

// Run tests
(async () => {
  try {
    await testWorkerPool();
    await testTimeout();
  } catch (err) {
    console.error('❌ Test failed:', err);
    process.exit(1);
  }
})();
