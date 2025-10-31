/**
 * Job Queue HTTP API
 * 
 * Endpoints:
 * - POST   /api/jobs          - Enqueue a new job
 * - GET    /api/jobs          - List jobs (with filters)
 * - GET    /api/jobs/:id      - Get job details
 * - DELETE /api/jobs/:id      - Cancel a job
 * - GET    /api/jobs/stats    - Get queue statistics
 * - POST   /api/jobs/cleanup  - Clean up old jobs
 * 
 * @module server-jobs
 */

import express from 'express';
import {
  initQueue,
  registerRunner,
  enqueue,
  getJob,
  listJobs,
  cancelJob,
  getStats,
  cleanupOldJobs,
  shutdown,
} from './core/jobs/queue.mjs';

const router = express.Router();

/**
 * POST /api/jobs - Enqueue a new job
 * 
 * Body:
 * {
 *   "type": "vectors.reindex",
 *   "payload": {"instance": "global_notes"},
 *   "priority": 0,
 *   "maxRetries": 3,
 *   "runAfter": 1698765432000  // optional: unix timestamp (ms)
 * }
 * 
 * Response:
 * {
 *   "ok": true,
 *   "jobId": "uuid",
 *   "message": "Job enqueued"
 * }
 */
router.post('/jobs', (req, res) => {
  try {
    const { type, payload, priority, maxRetries, runAfter } = req.body;
    
    if (!type) {
      return res.status(400).json({
        ok: false,
        error: 'Missing required field: type',
      });
    }
    
    const jobId = enqueue({
      type,
      payload: payload || {},
      priority,
      maxRetries,
      runAfter,
    });
    
    res.json({
      ok: true,
      jobId,
      message: 'Job enqueued',
    });
    
  } catch (err) {
    console.error('[jobs-api] Enqueue error:', err);
    res.status(500).json({
      ok: false,
      error: err.message,
    });
  }
});

/**
 * GET /api/jobs - List jobs
 * 
 * Query params:
 * - status: pending|running|completed|failed|cancelled
 * - type: job type filter
 * - limit: max results (default: 50)
 * 
 * Response:
 * {
 *   "ok": true,
 *   "jobs": [...]
 * }
 */
router.get('/jobs', (req, res) => {
  try {
    const { status, type, limit } = req.query;
    
    const jobs = listJobs({
      status,
      type,
      limit: limit ? parseInt(limit, 10) : undefined,
    });
    
    res.json({
      ok: true,
      jobs,
    });
    
  } catch (err) {
    console.error('[jobs-api] List error:', err);
    res.status(500).json({
      ok: false,
      error: err.message,
    });
  }
});

/**
 * GET /api/jobs/:id - Get job details
 * 
 * Response:
 * {
 *   "ok": true,
 *   "job": {...}
 * }
 */
router.get('/jobs/:id', (req, res) => {
  try {
    const { id } = req.params;
    const job = getJob(id);
    
    if (!job) {
      return res.status(404).json({
        ok: false,
        error: 'Job not found',
      });
    }
    
    res.json({
      ok: true,
      job,
    });
    
  } catch (err) {
    console.error('[jobs-api] Get error:', err);
    res.status(500).json({
      ok: false,
      error: err.message,
    });
  }
});

/**
 * DELETE /api/jobs/:id - Cancel a job
 * 
 * Response:
 * {
 *   "ok": true,
 *   "message": "Job cancelled"
 * }
 */
router.delete('/jobs/:id', (req, res) => {
  try {
    const { id } = req.params;
    const cancelled = cancelJob(id);
    
    if (!cancelled) {
      return res.status(404).json({
        ok: false,
        error: 'Job not found or not cancellable',
      });
    }
    
    res.json({
      ok: true,
      message: 'Job cancelled',
    });
    
  } catch (err) {
    console.error('[jobs-api] Cancel error:', err);
    res.status(500).json({
      ok: false,
      error: err.message,
    });
  }
});

/**
 * GET /api/jobs/stats - Get queue statistics
 * 
 * Response:
 * {
 *   "ok": true,
 *   "stats": {
 *     "pending": 5,
 *     "running": 2,
 *     "completed": 123,
 *     "failed": 3,
 *     "cancelled": 1,
 *     "total": 134,
 *     "concurrency": 5,
 *     "pollInterval": 5000
 *   }
 * }
 */
router.get('/jobs-stats', (req, res) => {
  try {
    const stats = getStats();
    
    res.json({
      ok: true,
      stats,
    });
    
  } catch (err) {
    console.error('[jobs-api] Stats error:', err);
    res.status(500).json({
      ok: false,
      error: err.message,
    });
  }
});

/**
 * POST /api/jobs/cleanup - Clean up old completed/failed jobs
 * 
 * Body:
 * {
 *   "olderThanDays": 7  // optional, default: 7
 * }
 * 
 * Response:
 * {
 *   "ok": true,
 *   "deletedCount": 42
 * }
 */
router.post('/jobs-cleanup', (req, res) => {
  try {
    const { olderThanDays = 7 } = req.body || {};
    const olderThanMs = olderThanDays * 24 * 60 * 60 * 1000;
    
    const deletedCount = cleanupOldJobs(olderThanMs);
    
    res.json({
      ok: true,
      deletedCount,
      message: `Deleted ${deletedCount} old jobs`,
    });
    
  } catch (err) {
    console.error('[jobs-api] Cleanup error:', err);
    res.status(500).json({
      ok: false,
      error: err.message,
    });
  }
});

/**
 * Initialize job queue with sample runners
 * @param {object} [opts] - Queue configuration
 */
export function setupJobQueue(opts = {}) {
  // Initialize queue
  initQueue(opts);
  
  // Register sample runners
  registerSampleRunners();
  
  console.log('[jobs-api] Job queue and runners initialized');
}

/**
 * Register sample job runners
 */
function registerSampleRunners() {
  // Example: Vector reindex job
  registerRunner('vectors.reindex', async (payload) => {
    const { instance } = payload;
    
    if (!instance) {
      throw new Error('Missing required field: instance');
    }
    
    console.log(`[runner:vectors.reindex] Starting reindex for instance: ${instance}`);
    
    // Simulate reindex work (in real implementation, call notes adapter)
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    console.log(`[runner:vectors.reindex] Completed for instance: ${instance}`);
    
    return {
      instance,
      vectorsReindexed: 100,
      duration: 2000,
    };
  });
  
  // Example: Bulk UCI commit job
  registerRunner('uci.bulk_commit', async (payload) => {
    const { instance, changes } = payload;
    
    if (!instance || !changes) {
      throw new Error('Missing required fields: instance, changes');
    }
    
    console.log(`[runner:uci.bulk_commit] Starting for instance: ${instance}`);
    
    // Simulate UCI work
    await new Promise(resolve => setTimeout(resolve, 1500));
    
    console.log(`[runner:uci.bulk_commit] Completed ${changes.length} changes`);
    
    return {
      instance,
      changesApplied: changes.length,
      duration: 1500,
    };
  });
  
  // Example: System backup job
  registerRunner('system.backup', async (payload) => {
    const { instance, target } = payload;
    
    console.log(`[runner:system.backup] Starting backup for: ${instance}`);
    
    // Simulate backup work
    await new Promise(resolve => setTimeout(resolve, 5000));
    
    console.log(`[runner:system.backup] Completed backup to: ${target}`);
    
    return {
      instance,
      target,
      backupSize: '1.2 MB',
      duration: 5000,
    };
  });
  
  console.log('[jobs-api] Registered runners: vectors.reindex, uci.bulk_commit, system.backup');
}

/**
 * Shutdown job queue
 */
export function shutdownJobQueue() {
  shutdown();
}

export default router;
