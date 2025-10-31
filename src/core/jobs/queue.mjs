/**
 * Job Queue - SQLite-based persistent queue with retry logic
 * 
 * Features:
 * - Persistent storage (survives restarts)
 * - Retry with exponential backoff
 * - Job status tracking (pending, running, completed, failed)
 * - Priority support
 * - Concurrency control
 * - Scheduled jobs (run_after)
 * 
 * @module core/jobs/queue
 */

import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/** @type {Database.Database|null} */
let db = null;

/** @type {Map<string, Function>} Job runners registry */
const runners = new Map();

/** @type {NodeJS.Timeout|null} */
let pollTimer = null;

const DEFAULT_CONFIG = {
  dbPath: './data/jobs.db',
  pollInterval: 5000,        // 5s polling
  maxRetries: 3,
  retryDelayBase: 5000,      // 5s base delay
  retryDelayMax: 300000,     // 5min max delay
  concurrency: 5,            // max 5 concurrent jobs
};

let config = { ...DEFAULT_CONFIG };

/**
 * Initialize job queue database
 * @param {object} opts - Configuration options
 * @param {string} [opts.dbPath] - SQLite database path
 * @param {number} [opts.pollInterval] - Polling interval in ms
 * @param {number} [opts.maxRetries] - Max retry attempts
 * @param {number} [opts.concurrency] - Max concurrent jobs
 */
export function initQueue(opts = {}) {
  config = { ...DEFAULT_CONFIG, ...opts };
  
  const dbPath = config.dbPath;
  const dir = dirname(dbPath);
  
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  
  db = new Database(dbPath);
  
  // Create jobs table
  db.exec(`
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      payload TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      priority INTEGER NOT NULL DEFAULT 0,
      retries INTEGER NOT NULL DEFAULT 0,
      max_retries INTEGER NOT NULL DEFAULT ${config.maxRetries},
      run_after INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      started_at INTEGER,
      completed_at INTEGER,
      error TEXT,
      result TEXT
    );
    
    CREATE INDEX IF NOT EXISTS idx_jobs_status_priority 
      ON jobs(status, priority DESC, created_at ASC);
    
    CREATE INDEX IF NOT EXISTS idx_jobs_run_after 
      ON jobs(run_after) WHERE status = 'pending';
  `);
  
  console.log('[queue] Initialized with db:', dbPath);
  
  // Start polling
  startPolling();
}

/**
 * Register a job runner
 * @param {string} type - Job type (e.g., 'vectors.reindex')
 * @param {Function} runner - Async function (payload) => result
 */
export function registerRunner(type, runner) {
  if (typeof runner !== 'function') {
    throw new Error(`Runner for type "${type}" must be a function`);
  }
  runners.set(type, runner);
  console.log(`[queue] Registered runner: ${type}`);
}

/**
 * Enqueue a new job
 * @param {object} job - Job definition
 * @param {string} job.type - Job type (must have registered runner)
 * @param {object} job.payload - Job payload (will be JSON serialized)
 * @param {number} [job.priority=0] - Higher = runs first
 * @param {number} [job.maxRetries] - Max retry attempts
 * @param {number} [job.runAfter] - Unix timestamp (ms) to run after
 * @returns {string} Job ID
 */
export function enqueue(job) {
  if (!db) throw new Error('Queue not initialized');
  if (!job.type) throw new Error('Job type is required');
  
  const id = randomUUID();
  const now = Date.now();
  
  const stmt = db.prepare(`
    INSERT INTO jobs (id, type, payload, priority, max_retries, run_after, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  
  stmt.run(
    id,
    job.type,
    JSON.stringify(job.payload || {}),
    job.priority || 0,
    job.maxRetries ?? config.maxRetries,
    job.runAfter || now,
    now
  );
  
  console.log(`[queue] Enqueued job ${id} (type: ${job.type}, priority: ${job.priority || 0})`);
  
  // Trigger immediate polling if job is ready
  if (!job.runAfter || job.runAfter <= now) {
    setImmediate(() => processNextJobs());
  }
  
  return id;
}

/**
 * Get job by ID
 * @param {string} id - Job ID
 * @returns {object|null} Job data
 */
export function getJob(id) {
  if (!db) throw new Error('Queue not initialized');
  
  const stmt = db.prepare('SELECT * FROM jobs WHERE id = ?');
  const row = stmt.get(id);
  
  if (!row) return null;
  
  return {
    id: row.id,
    type: row.type,
    payload: JSON.parse(row.payload),
    status: row.status,
    priority: row.priority,
    retries: row.retries,
    maxRetries: row.max_retries,
    runAfter: row.run_after,
    createdAt: row.created_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    error: row.error,
    result: row.result ? JSON.parse(row.result) : null,
  };
}

/**
 * List jobs with filters
 * @param {object} [filters] - Query filters
 * @param {string} [filters.status] - Filter by status
 * @param {string} [filters.type] - Filter by type
 * @param {number} [filters.limit=50] - Max results
 * @returns {object[]} Jobs array
 */
export function listJobs(filters = {}) {
  if (!db) throw new Error('Queue not initialized');
  
  let query = 'SELECT * FROM jobs WHERE 1=1';
  const params = [];
  
  if (filters.status) {
    query += ' AND status = ?';
    params.push(filters.status);
  }
  
  if (filters.type) {
    query += ' AND type = ?';
    params.push(filters.type);
  }
  
  query += ' ORDER BY priority DESC, created_at DESC LIMIT ?';
  params.push(filters.limit || 50);
  
  const stmt = db.prepare(query);
  const rows = stmt.all(...params);
  
  return rows.map(row => ({
    id: row.id,
    type: row.type,
    payload: JSON.parse(row.payload),
    status: row.status,
    priority: row.priority,
    retries: row.retries,
    maxRetries: row.max_retries,
    runAfter: row.run_after,
    createdAt: row.created_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    error: row.error,
    result: row.result ? JSON.parse(row.result) : null,
  }));
}

/**
 * Cancel a pending job
 * @param {string} id - Job ID
 * @returns {boolean} Success
 */
export function cancelJob(id) {
  if (!db) throw new Error('Queue not initialized');
  
  const stmt = db.prepare(`
    UPDATE jobs 
    SET status = 'cancelled', completed_at = ?
    WHERE id = ? AND status = 'pending'
  `);
  
  const result = stmt.run(Date.now(), id);
  return result.changes > 0;
}

/**
 * Start polling for jobs
 */
function startPolling() {
  if (pollTimer) return;
  
  pollTimer = setInterval(() => {
    processNextJobs().catch(err => {
      console.error('[queue] Polling error:', err);
    });
  }, config.pollInterval);
  
  console.log(`[queue] Polling started (interval: ${config.pollInterval}ms)`);
}

/**
 * Stop polling
 */
export function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
    console.log('[queue] Polling stopped');
  }
}

/**
 * Process next available jobs
 */
async function processNextJobs() {
  if (!db) return;
  
  const now = Date.now();
  
  // Count running jobs
  const countStmt = db.prepare(`SELECT COUNT(*) as count FROM jobs WHERE status = 'running'`);
  const { count } = countStmt.get();
  
  if (count >= config.concurrency) {
    return; // At capacity
  }
  
  const available = config.concurrency - count;
  
  // Find next jobs (pending, ready to run, by priority)
  const stmt = db.prepare(`
    SELECT id, type, payload, retries, max_retries
    FROM jobs
    WHERE status = 'pending' AND run_after <= ?
    ORDER BY priority DESC, created_at ASC
    LIMIT ?
  `);
  
  const jobs = stmt.all(now, available);
  
  // Process each job
  for (const job of jobs) {
    processJob(job).catch(err => {
      console.error(`[queue] Failed to process job ${job.id}:`, err);
    });
  }
}

/**
 * Process a single job
 * @param {object} job - Job row from DB
 */
async function processJob(job) {
  const runner = runners.get(job.type);
  
  if (!runner) {
    console.error(`[queue] No runner for job type: ${job.type}`);
    markFailed(job.id, `No runner registered for type: ${job.type}`);
    return;
  }
  
  // Mark as running
  const updateStmt = db.prepare(`
    UPDATE jobs 
    SET status = 'running', started_at = ?
    WHERE id = ? AND status = 'pending'
  `);
  
  const result = updateStmt.run(Date.now(), job.id);
  if (result.changes === 0) {
    return; // Already running or changed
  }
  
  console.log(`[queue] Processing job ${job.id} (type: ${job.type}, attempt: ${job.retries + 1})`);
  
  try {
    const payload = JSON.parse(job.payload);
    const jobResult = await runner(payload);
    
    // Mark as completed
    markCompleted(job.id, jobResult);
    console.log(`[queue] ✅ Job ${job.id} completed`);
    
  } catch (err) {
    console.error(`[queue] ❌ Job ${job.id} failed:`, err.message);
    
    // Check if should retry
    if (job.retries < job.max_retries) {
      const nextRetry = job.retries + 1;
      const delay = Math.min(
        config.retryDelayBase * Math.pow(2, job.retries),
        config.retryDelayMax
      );
      const runAfter = Date.now() + delay;
      
      console.log(`[queue] 🔄 Will retry job ${job.id} in ${delay}ms (attempt ${nextRetry + 1}/${job.max_retries + 1})`);
      
      const retryStmt = db.prepare(`
        UPDATE jobs
        SET status = 'pending', retries = ?, run_after = ?, error = ?
        WHERE id = ?
      `);
      
      retryStmt.run(nextRetry, runAfter, err.message, job.id);
    } else {
      // Max retries exceeded
      markFailed(job.id, err.message);
      console.log(`[queue] ⛔ Job ${job.id} failed permanently (max retries exceeded)`);
    }
  }
}

/**
 * Mark job as completed
 */
function markCompleted(id, result) {
  const stmt = db.prepare(`
    UPDATE jobs
    SET status = 'completed', completed_at = ?, result = ?
    WHERE id = ?
  `);
  
  stmt.run(Date.now(), JSON.stringify(result), id);
}

/**
 * Mark job as failed
 */
function markFailed(id, error) {
  const stmt = db.prepare(`
    UPDATE jobs
    SET status = 'failed', completed_at = ?, error = ?
    WHERE id = ?
  `);
  
  stmt.run(Date.now(), error, id);
}

/**
 * Get queue statistics
 * @returns {object} Stats
 */
export function getStats() {
  if (!db) throw new Error('Queue not initialized');
  
  const stmt = db.prepare(`
    SELECT 
      status,
      COUNT(*) as count
    FROM jobs
    GROUP BY status
  `);
  
  const rows = stmt.all();
  const stats = {
    pending: 0,
    running: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
  };
  
  for (const row of rows) {
    stats[row.status] = row.count;
  }
  
  return {
    ...stats,
    total: Object.values(stats).reduce((a, b) => a + b, 0),
    concurrency: config.concurrency,
    pollInterval: config.pollInterval,
  };
}

/**
 * Clean up old jobs
 * @param {number} olderThanMs - Delete jobs older than this (ms)
 * @returns {number} Deleted count
 */
export function cleanupOldJobs(olderThanMs = 7 * 24 * 60 * 60 * 1000) {
  if (!db) throw new Error('Queue not initialized');
  
  const cutoff = Date.now() - olderThanMs;
  
  const stmt = db.prepare(`
    DELETE FROM jobs
    WHERE status IN ('completed', 'failed', 'cancelled')
      AND completed_at < ?
  `);
  
  const result = stmt.run(cutoff);
  console.log(`[queue] Cleaned up ${result.changes} old jobs`);
  
  return result.changes;
}

/**
 * Shutdown queue gracefully
 */
export function shutdown() {
  stopPolling();
  
  if (db) {
    db.close();
    db = null;
    console.log('[queue] Shutdown complete');
  }
}
