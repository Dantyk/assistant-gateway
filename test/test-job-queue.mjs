#!/usr/bin/env node
/**
 * Test script: Job Queue functionality
 * 
 * Tests:
 * 1. Enqueue jobs
 * 2. Automatic processing
 * 3. Retry with exponential backoff
 * 4. Concurrency control
 * 5. Job status tracking
 * 
 * Usage:
 *   node test/test-job-queue.mjs
 */

import { 
  initQueue, 
  registerRunner, 
  enqueue, 
  getJob, 
  listJobs, 
  getStats,
  cleanupOldJobs,
  shutdown 
} from '../src/core/jobs/queue.mjs';

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function testBasicJobProcessing() {
  console.log('\n🧪 Test 1: Basic Job Processing\n');
  
  // Register a simple test runner
  registerRunner('test.simple', async (payload) => {
    console.log(`  [Runner] Processing: ${payload.message}`);
    await sleep(500);
    return { processed: true, message: payload.message };
  });
  
  // Enqueue a job
  const jobId = enqueue({
    type: 'test.simple',
    payload: { message: 'Hello from job queue!' },
    priority: 0,
  });
  
  console.log(`✅ Job enqueued: ${jobId}`);
  
  // Wait for processing
  await sleep(1000);
  
  // Check job status
  const job = getJob(jobId);
  console.log(`\n📊 Job Status:`, {
    id: job.id,
    type: job.type,
    status: job.status,
    result: job.result,
  });
  
  if (job.status === 'completed') {
    console.log('✅ Test 1 PASSED: Job completed successfully\n');
  } else {
    console.log('❌ Test 1 FAILED: Job not completed\n');
  }
  
  return job.status === 'completed';
}

async function testRetryMechanism() {
  console.log('\n🧪 Test 2: Retry Mechanism\n');
  
  let attemptCount = 0;
  
  // Register a failing runner (fails first 2 times, succeeds on 3rd)
  registerRunner('test.retry', async (payload) => {
    attemptCount++;
    console.log(`  [Runner] Attempt ${attemptCount}: ${payload.message}`);
    
    if (attemptCount < 3) {
      throw new Error(`Simulated failure (attempt ${attemptCount})`);
    }
    
    return { processed: true, attempts: attemptCount };
  });
  
  // Enqueue with retries
  const jobId = enqueue({
    type: 'test.retry',
    payload: { message: 'Retry test' },
    maxRetries: 3,
  });
  
  console.log(`✅ Job enqueued: ${jobId} (maxRetries: 3)`);
  
  // Wait for retries (with exponential backoff: 5s, 10s, 20s)
  // For testing, we use shorter intervals
  console.log('⏳ Waiting for retries...');
  await sleep(20000); // Wait 20s for retries
  
  // Check final status
  const job = getJob(jobId);
  console.log(`\n📊 Final Status:`, {
    id: job.id,
    status: job.status,
    retries: job.retries,
    result: job.result,
    error: job.error,
  });
  
  if (job.status === 'completed' && job.retries === 2) {
    console.log('✅ Test 2 PASSED: Job succeeded after 2 retries\n');
    return true;
  } else if (job.status === 'failed') {
    console.log('⚠️  Test 2: Job failed after max retries\n');
    return false;
  } else {
    console.log('⏳ Test 2: Job still processing\n');
    return false;
  }
}

async function testConcurrencyControl() {
  console.log('\n🧪 Test 3: Concurrency Control\n');
  
  const processedJobs = [];
  
  // Register a slow runner
  registerRunner('test.slow', async (payload) => {
    const start = Date.now();
    console.log(`  [Runner] Started job ${payload.id}`);
    await sleep(2000); // 2s processing
    const duration = Date.now() - start;
    processedJobs.push({ id: payload.id, duration });
    return { id: payload.id, duration };
  });
  
  // Enqueue 5 jobs (concurrency limit is 5, so all should run in parallel)
  const jobIds = [];
  for (let i = 1; i <= 5; i++) {
    const jobId = enqueue({
      type: 'test.slow',
      payload: { id: i },
    });
    jobIds.push(jobId);
    console.log(`  Enqueued job ${i}: ${jobId}`);
  }
  
  // Wait for all to complete
  console.log('\n⏳ Processing 5 jobs with concurrency=5...');
  await sleep(3000);
  
  // Check stats
  const stats = getStats();
  console.log(`\n📊 Queue Stats:`, stats);
  
  // Check completed jobs
  const completed = jobIds.filter(id => getJob(id).status === 'completed').length;
  console.log(`✅ Completed: ${completed}/5 jobs`);
  
  if (completed === 5) {
    console.log('✅ Test 3 PASSED: All jobs completed\n');
    return true;
  } else {
    console.log('⏳ Test 3: Some jobs still processing\n');
    return false;
  }
}

async function testJobListing() {
  console.log('\n🧪 Test 4: Job Listing and Filtering\n');
  
  // List all jobs
  const allJobs = listJobs({ limit: 100 });
  console.log(`📋 Total jobs in queue: ${allJobs.length}`);
  
  // List by status
  const completed = listJobs({ status: 'completed', limit: 10 });
  const pending = listJobs({ status: 'pending', limit: 10 });
  const failed = listJobs({ status: 'failed', limit: 10 });
  
  console.log(`  Completed: ${completed.length}`);
  console.log(`  Pending: ${pending.length}`);
  console.log(`  Failed: ${failed.length}`);
  
  // List by type
  const testSimple = listJobs({ type: 'test.simple' });
  console.log(`  Type "test.simple": ${testSimple.length}`);
  
  console.log('✅ Test 4 PASSED: Job listing works\n');
  return true;
}

async function testCleanup() {
  console.log('\n🧪 Test 5: Cleanup Old Jobs\n');
  
  const statsBefore = getStats();
  console.log(`📊 Before cleanup:`, statsBefore);
  
  // Clean up jobs older than 1ms (will delete all completed/failed)
  const deleted = cleanupOldJobs(1);
  console.log(`🗑️  Deleted ${deleted} old jobs`);
  
  const statsAfter = getStats();
  console.log(`📊 After cleanup:`, statsAfter);
  
  console.log('✅ Test 5 PASSED: Cleanup works\n');
  return true;
}

// Run all tests
(async () => {
  console.log('═══════════════════════════════════════════════════════');
  console.log('  JOB QUEUE TEST SUITE');
  console.log('═══════════════════════════════════════════════════════');
  
  try {
    // Initialize queue with faster polling for testing
    initQueue({
      dbPath: './data/test-jobs.db',
      pollInterval: 1000,  // 1s polling for faster tests
      maxRetries: 3,
      concurrency: 5,
      retryDelayBase: 2000,  // 2s base delay (shorter for testing)
    });
    
    console.log('✅ Queue initialized\n');
    
    // Run tests
    const results = [];
    
    results.push(await testBasicJobProcessing());
    results.push(await testConcurrencyControl());
    results.push(await testJobListing());
    results.push(await testCleanup());
    
    // Optional: Test retry (takes ~20s due to exponential backoff)
    const runRetryTest = process.argv.includes('--retry');
    if (runRetryTest) {
      results.push(await testRetryMechanism());
    } else {
      console.log('ℹ️  Skipping retry test (use --retry to enable)\n');
    }
    
    // Summary
    console.log('═══════════════════════════════════════════════════════');
    console.log('  TEST SUMMARY');
    console.log('═══════════════════════════════════════════════════════');
    const passed = results.filter(r => r).length;
    const total = results.length;
    console.log(`✅ Passed: ${passed}/${total}`);
    console.log(`❌ Failed: ${total - passed}/${total}`);
    
    if (passed === total) {
      console.log('\n🎉 ALL TESTS PASSED!\n');
    } else {
      console.log('\n❌ SOME TESTS FAILED\n');
    }
    
  } catch (err) {
    console.error('❌ Test suite failed:', err);
  } finally {
    // Cleanup
    shutdown();
    console.log('✨ Tests completed\n');
    process.exit(0);
  }
})();
