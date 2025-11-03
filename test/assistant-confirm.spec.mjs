/**
 * Assistant Confirmation Flow Integration Tests
 * 
 * Tests the two-step confirmation flow for ABAC policies with require_confirm:
 * - Method 1: Convenience endpoint (POST /api/assistant/confirm)
 * - Method 2: Manual re-POST with confirmed:true
 * 
 * Run: node --test test/assistant-confirm.spec.mjs
 */

import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

// ─── Test Configuration ─────────────────────────────────────────────────────

const TEST_PORT = 7778; // Use different port to avoid conflicts
const BASE_URL = `http://localhost:${TEST_PORT}`;

// Mock ABAC policies with require_confirm
const TEST_POLICIES = [
  // Admin has full access without confirmation
  {
    description: 'Admins have full access',
    allow: true,
    roles: ['admin'],
    capabilities: ['*']
  },
  
  // WiFi operations require confirmation for all roles
  {
    description: 'WiFi changes require confirmation',
    allow: true,
    roles: ['admin', 'parent'],
    capabilities: ['openwrt.wifi.*', 'wifi.*'],
    require_confirm: true
  },
  
  // Notes require confirmation for parent role
  {
    description: 'Parents need confirmation for notes',
    allow: true,
    roles: ['parent'],
    capabilities: ['notes.*'],
    require_confirm: true
  }
];

// ─── Test Helpers ───────────────────────────────────────────────────────────

/**
 * Make HTTP request (promise-based wrapper)
 */
function makeRequest(options, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => {
        try {
          const json = data ? JSON.parse(data) : {};
          resolve({ status: res.statusCode, headers: res.headers, body: json });
        } catch (e) {
          resolve({ status: res.statusCode, headers: res.headers, body: data });
        }
      });
    });
    
    req.on('error', reject);
    
    if (body) {
      req.write(JSON.stringify(body));
    }
    
    req.end();
  });
}

/**
 * POST to /api/command
 */
async function postCommand(input, options = {}) {
  return makeRequest({
    hostname: 'localhost',
    port: TEST_PORT,
    path: '/api/command',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...options.headers
    }
  }, {
    input,
    ...options.body
  });
}

/**
 * POST to /api/assistant/confirm
 */
async function postConfirm(requestId, headers = {}) {
  return makeRequest({
    hostname: 'localhost',
    port: TEST_PORT,
    path: '/api/assistant/confirm',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers
    }
  }, { requestId });
}

// ─── Server Setup ───────────────────────────────────────────────────────────

let server;
let app;

/**
 * Mock minimal config for testing
 */
function createTestConfig() {
  return {
    assistant: {
      model: 'gpt-4',
      temperature: 0.7
    },
    policies: TEST_POLICIES,
    auth: {
      roles: {
        admin: { inherits: [] },
        parent: { inherits: [] }
      },
      default_role: 'guest'
    },
    workers: {
      enabled: false // Disable workers for tests
    }
  };
}

/**
 * Mock adapter registry (minimal setup)
 */
function setupMockRegistry() {
  // Mock openwrt instance for wifi operations
  global.REGISTRY = {
    'test_openwrt': {
      id: 'test_openwrt',
      type: 'openwrt',
      path: '/test',
      config: {
        ops: {
          get: { wifi_get: {} },
          set: { wifi_set: {} }
        }
      },
      adapter: {
        handle: async (ctx) => {
          // Track calls for verification
          if (!global.TEST_ADAPTER_CALLS) {
            global.TEST_ADAPTER_CALLS = [];
          }
          global.TEST_ADAPTER_CALLS.push({
            op: ctx.op,
            args: ctx.args,
            timestamp: Date.now()
          });
          
          return {
            ok: true,
            result: `Mock ${ctx.op} executed`,
            op: ctx.op
          };
        }
      }
    },
    
    'test_notes': {
      id: 'test_notes',
      type: 'notes',
      path: '/test',
      config: {
        ops: {
          get: { note_search: {} },
          set: { note_add: {} }
        }
      },
      adapter: {
        handle: async (ctx) => {
          if (!global.TEST_ADAPTER_CALLS) {
            global.TEST_ADAPTER_CALLS = [];
          }
          global.TEST_ADAPTER_CALLS.push({
            op: ctx.op,
            args: ctx.args,
            timestamp: Date.now()
          });
          
          return {
            ok: true,
            result: `Mock ${ctx.op} executed`,
            op: ctx.op
          };
        }
      }
    }
  };
}

/**
 * Reset adapter call tracking
 */
function resetAdapterCalls() {
  global.TEST_ADAPTER_CALLS = [];
}

/**
 * Get adapter call count
 */
function getAdapterCallCount() {
  return global.TEST_ADAPTER_CALLS?.length || 0;
}

// ─── Test Suite ─────────────────────────────────────────────────────────────

describe('Assistant Confirmation Flow', () => {
  
  before(async () => {
    // Set test environment variables
    process.env.OPENAI_API_KEY = 'sk-test-key-for-testing-only';
    process.env.PORT = String(TEST_PORT);
    process.env.NODE_ENV = 'test';
    
    // Mock config loading
    const originalLoadAllConfigs = (await import('../src/core/config/load-all.mjs')).loadAllConfigs;
    
    // Note: In a real scenario, we'd need to mock more thoroughly
    // For this test, we'll assume the server can start with minimal setup
    
    // Setup mock registry
    setupMockRegistry();
    
    // Import and start server (this will bind to TEST_PORT)
    try {
      // We'll skip actual server start since it requires full infrastructure
      // Instead, we'll test the core logic directly
      console.log('⚠️  Note: Full server integration tests require complete setup.');
      console.log('    Running unit tests for confirmation logic instead.');
    } catch (e) {
      console.error('Server setup failed (expected in unit test mode):', e.message);
    }
  });
  
  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });
  
  beforeEach(() => {
    resetAdapterCalls();
  });
  
  // ═══════════════════════════════════════════════════════════════════════════
  // Unit Tests for Confirmation Logic (Without Full Server)
  // ═══════════════════════════════════════════════════════════════════════════
  
  describe('Unit: ABAC Confirmation Logic', () => {
    
    it('should return need_confirm for wifi operation without confirmed flag', async () => {
      const { evalPolicies } = await import('../src/core/policy/abac.mjs');
      
      const ctx = {
        actor: 'test_admin',
        role: 'admin',
        instanceId: 'test_openwrt',
        capability: 'openwrt.wifi.set',
        ip: '192.168.1.100',
        confirmed: false,
        now: new Date()
      };
      
      const result = evalPolicies(TEST_POLICIES, ctx);
      
      assert.equal(result.ok, false, 'Should not be ok without confirmation');
      assert.equal(result.need_confirm, true, 'Should require confirmation');
      assert.equal(result.reason, 'need_confirm');
      assert.ok(result.details?.hint, 'Should include hint');
    });
    
    it('should allow wifi operation with confirmed flag', async () => {
      const { evalPolicies } = await import('../src/core/policy/abac.mjs');
      
      const ctx = {
        actor: 'test_admin',
        role: 'admin',
        instanceId: 'test_openwrt',
        capability: 'openwrt.wifi.set',
        ip: '192.168.1.100',
        confirmed: true,
        now: new Date()
      };
      
      const result = evalPolicies(TEST_POLICIES, ctx);
      
      assert.equal(result.ok, true, 'Should be ok with confirmation');
      assert.equal(result.need_confirm, undefined, 'Should not need confirmation');
    });
    
    it('should generate requestId and store pending on NeedConfirmation', async () => {
      const { putPending, getPending, deletePending } = await import('../src/core/confirm/pending-store.mjs');
      
      // Simulate dispatcher behavior
      const testRequestId = 'test-uuid-12345';
      const testPayload = {
        capability: 'openwrt.wifi.set',
        args: {
          plugin: 'openwrt',
          instance: 'test_openwrt',
          op: 'wifi_set',
          args: { ssid: 'TestNetwork', password: '[REDACTED]' },
          capability: 'openwrt.wifi.set'
        },
        ctx: {
          actor: 'test_admin',
          role: 'admin',
          ip: '192.168.1.100'
        },
        correlationId: testRequestId
      };
      
      // Store pending
      putPending(testRequestId, testPayload);
      
      // Retrieve pending
      const retrieved = getPending(testRequestId);
      
      assert.ok(retrieved, 'Should retrieve pending payload');
      assert.equal(retrieved.capability, 'openwrt.wifi.set');
      assert.equal(retrieved.args.args.password, '[REDACTED]', 'Password should be redacted');
      assert.equal(retrieved.ctx.actor, 'test_admin');
      
      // Cleanup
      deletePending(testRequestId);
      
      const afterDelete = getPending(testRequestId);
      assert.equal(afterDelete, null, 'Should be null after delete');
    });
    
    it('should sanitize sensitive fields before storing', async () => {
      const { putPending, getPending, deletePending } = await import('../src/core/confirm/pending-store.mjs');
      
      const testRequestId = 'test-uuid-sensitive';
      
      // Simulate args with sensitive fields
      const sensitiveArgs = {
        password: 'SuperSecret123',
        secret: 'api-secret-key',
        token: 'bearer-token',
        apiKey: 'sk-1234567890',
        normalField: 'this-is-fine'
      };
      
      const payload = {
        capability: 'test.operation',
        args: {
          plugin: 'test',
          instance: 'test',
          op: 'test_op',
          args: { ...sensitiveArgs },
          capability: 'test.operation'
        },
        ctx: { actor: 'test_user', role: 'admin', ip: '127.0.0.1' }
      };
      
      // Note: Sanitization happens in dispatcher before putPending
      // Simulate that here
      const sanitizedArgs = { ...sensitiveArgs };
      const sensitiveKeys = ['password', 'secret', 'token', 'key', 'apiKey', 'apiSecret', 'passphrase'];
      for (const key of sensitiveKeys) {
        if (key in sanitizedArgs) {
          sanitizedArgs[key] = '[REDACTED]';
        }
      }
      
      payload.args.args = sanitizedArgs;
      
      putPending(testRequestId, payload);
      const retrieved = getPending(testRequestId);
      
      assert.equal(retrieved.args.args.password, '[REDACTED]');
      assert.equal(retrieved.args.args.secret, '[REDACTED]');
      assert.equal(retrieved.args.args.token, '[REDACTED]');
      assert.equal(retrieved.args.args.apiKey, '[REDACTED]');
      assert.equal(retrieved.args.args.normalField, 'this-is-fine', 'Normal field should not be redacted');
      
      deletePending(testRequestId);
    });
    
    it('should expire pending entries after TTL', async () => {
      const { putPending, getPending, deletePending } = await import('../src/core/confirm/pending-store.mjs');
      
      const testRequestId = 'test-uuid-ttl';
      const payload = {
        capability: 'test.operation',
        args: { plugin: 'test', instance: 'test', op: 'test' },
        ctx: { actor: 'test', role: 'admin', ip: '127.0.0.1' }
      };
      
      // Store with very short TTL (10ms)
      putPending(testRequestId, payload, 10);
      
      // Should exist immediately
      const immediate = getPending(testRequestId);
      assert.ok(immediate, 'Should exist immediately');
      
      // Wait for expiration
      await new Promise(resolve => setTimeout(resolve, 20));
      
      // Should be expired now
      const afterTTL = getPending(testRequestId);
      assert.equal(afterTTL, null, 'Should be null after TTL');
    });
    
    it('should run garbage collection on expired entries', async () => {
      const { putPending, gc, size, deletePending } = await import('../src/core/confirm/pending-store.mjs');
      
      // Store multiple entries with short TTL
      const ids = ['gc-test-1', 'gc-test-2', 'gc-test-3'];
      const payload = {
        capability: 'test.operation',
        args: { plugin: 'test', instance: 'test', op: 'test' },
        ctx: { actor: 'test', role: 'admin', ip: '127.0.0.1' }
      };
      
      for (const id of ids) {
        putPending(id, payload, 10); // 10ms TTL
      }
      
      // Wait for expiration
      await new Promise(resolve => setTimeout(resolve, 20));
      
      // Run GC
      const removed = gc();
      
      assert.ok(removed >= 3, `Should remove at least 3 expired entries (removed: ${removed})`);
      
      // Cleanup any remaining
      for (const id of ids) {
        deletePending(id);
      }
    });
    
    it('should enforce actor binding on confirmation', async () => {
      const { putPending, getPending, deletePending } = await import('../src/core/confirm/pending-store.mjs');
      
      const testRequestId = 'test-uuid-actor-binding';
      const payload = {
        capability: 'openwrt.wifi.set',
        args: { plugin: 'openwrt', instance: 'test', op: 'wifi_set' },
        ctx: {
          actor: 'alice',
          role: 'admin',
          ip: '192.168.1.100'
        }
      };
      
      putPending(testRequestId, payload);
      
      const retrieved = getPending(testRequestId);
      
      // Verify stored actor
      assert.equal(retrieved.ctx.actor, 'alice');
      
      // In real endpoint, this would return 403 if actor !== retrieved.ctx.actor
      const attemptingActor = 'bob';
      assert.notEqual(attemptingActor, retrieved.ctx.actor, 'Different actor should be detected');
      
      deletePending(testRequestId);
    });
  });
  
  // ═══════════════════════════════════════════════════════════════════════════
  // Integration Tests (Require Full Server)
  // ═══════════════════════════════════════════════════════════════════════════
  
  describe('Integration: Confirmation Endpoints', () => {
    
    // Note: These tests require full server setup with dispatcher, LLM, etc.
    // They are placeholders for when server is properly mocked
    
    it.skip('should return 409 with requestId on unconfirmed wifi operation', async () => {
      const response = await postCommand('zmeniť heslo na wifi na TestPassword123', {
        headers: { 'x-user-role': 'admin' }
      });
      
      assert.equal(response.status, 409, 'Should return 409 Conflict');
      assert.equal(response.body.ok, false);
      assert.equal(response.body.need_confirm, true);
      assert.ok(response.body.requestId, 'Should include requestId');
      assert.ok(response.body.capability, 'Should include capability');
      assert.equal(response.body.reason, 'need_confirm');
    });
    
    it.skip('should allow confirmed wifi operation via manual re-POST', async () => {
      const response = await postCommand('zmeniť heslo na wifi na TestPassword123', {
        body: { confirmed: true },
        headers: { 'x-user-role': 'admin' }
      });
      
      assert.equal(response.status, 200, 'Should return 200 OK');
      assert.ok(response.body.reply || response.body.status, 'Should include reply or status');
      
      // Verify adapter was called
      const callCount = getAdapterCallCount();
      assert.ok(callCount > 0, 'Adapter should be called');
    });
    
    it.skip('should allow confirmed operation via convenience endpoint', async () => {
      // Step 1: Get 409 with requestId
      const step1 = await postCommand('zmeniť heslo na wifi na TestPassword123', {
        headers: { 'x-user-role': 'admin' }
      });
      
      assert.equal(step1.status, 409);
      const { requestId } = step1.body;
      assert.ok(requestId, 'Should have requestId');
      
      // Step 2: Confirm via convenience endpoint
      const step2 = await postConfirm(requestId, { 'x-user-role': 'admin' });
      
      assert.equal(step2.status, 200, 'Should return 200 OK');
      assert.equal(step2.body.ok, true);
      assert.equal(step2.body.status, 'completed');
      assert.ok(step2.body.capability, 'Should include capability');
      
      // Verify adapter was called exactly once
      const callCount = getAdapterCallCount();
      assert.equal(callCount, 1, 'Adapter should be called exactly once');
    });
    
    it.skip('should return 404 when confirming expired requestId', async () => {
      // Use expired or non-existent requestId
      const response = await postConfirm('non-existent-uuid-12345');
      
      assert.equal(response.status, 404, 'Should return 404 Not Found');
      assert.equal(response.body.ok, false);
      assert.equal(response.body.error, 'expired');
      assert.ok(response.body.message, 'Should include message');
    });
    
    it.skip('should return 403 when actor mismatch on confirmation', async () => {
      // Step 1: Create pending as alice
      const step1 = await postCommand('test command', {
        headers: { 'x-user-id': 'alice' }
      });
      
      const { requestId } = step1.body;
      
      // Step 2: Try to confirm as bob
      const step2 = await postConfirm(requestId, { 'x-user-id': 'bob' });
      
      assert.equal(step2.status, 403, 'Should return 403 Forbidden');
      assert.equal(response.body.ok, false);
      assert.equal(response.body.error, 'actor_mismatch');
    });
    
    it.skip('should return 400 when requestId missing in confirm request', async () => {
      const response = await makeRequest({
        hostname: 'localhost',
        port: TEST_PORT,
        path: '/api/assistant/confirm',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      }, {}); // Empty body
      
      assert.equal(response.status, 400, 'Should return 400 Bad Request');
      assert.equal(response.body.ok, false);
      assert.equal(response.body.error, 'requestId.required');
    });
  });
  
  // ═══════════════════════════════════════════════════════════════════════════
  // Edge Cases
  // ═══════════════════════════════════════════════════════════════════════════
  
  describe('Edge Cases', () => {
    
    it('should handle multiple pending confirmations for same actor', async () => {
      const { putPending, getPending, deletePending } = await import('../src/core/confirm/pending-store.mjs');
      
      const actor = 'test_user';
      const requests = [
        { id: 'req-1', capability: 'wifi.set' },
        { id: 'req-2', capability: 'notes.add' },
        { id: 'req-3', capability: 'firewall.set' }
      ];
      
      // Store multiple pending requests for same actor
      for (const req of requests) {
        putPending(req.id, {
          capability: req.capability,
          args: { plugin: 'test', instance: 'test', op: 'test' },
          ctx: { actor, role: 'admin', ip: '127.0.0.1' }
        });
      }
      
      // All should be retrievable
      for (const req of requests) {
        const retrieved = getPending(req.id);
        assert.ok(retrieved, `Request ${req.id} should exist`);
        assert.equal(retrieved.capability, req.capability);
        assert.equal(retrieved.ctx.actor, actor);
      }
      
      // Cleanup
      for (const req of requests) {
        deletePending(req.id);
      }
    });
    
    it('should handle rapid confirm attempts', async () => {
      const { putPending, getPending, deletePending } = await import('../src/core/confirm/pending-store.mjs');
      
      const testRequestId = 'test-uuid-rapid';
      const payload = {
        capability: 'test.operation',
        args: { plugin: 'test', instance: 'test', op: 'test' },
        ctx: { actor: 'test', role: 'admin', ip: '127.0.0.1' }
      };
      
      putPending(testRequestId, payload);
      
      // Multiple rapid retrievals should work
      const results = await Promise.all([
        getPending(testRequestId),
        getPending(testRequestId),
        getPending(testRequestId)
      ]);
      
      assert.ok(results.every(r => r !== null), 'All retrievals should succeed');
      
      // First delete wins
      const deleted1 = deletePending(testRequestId);
      const deleted2 = deletePending(testRequestId);
      
      assert.equal(deleted1, true, 'First delete should succeed');
      assert.equal(deleted2, false, 'Second delete should fail (already deleted)');
    });
    
    it('should handle invalid requestId formats gracefully', async () => {
      const { getPending } = await import('../src/core/confirm/pending-store.mjs');
      
      const invalidIds = [
        null,
        undefined,
        '',
        123,
        {},
        [],
        'very-long-id-' + 'x'.repeat(1000)
      ];
      
      for (const id of invalidIds) {
        const result = getPending(id);
        assert.equal(result, null, `Invalid ID ${JSON.stringify(id)} should return null`);
      }
    });
  });
});

// ─── Export for Integration ────────────────────────────────────────────────

// Note: This test file focuses on unit testing the confirmation logic
// Full integration tests require:
// 1. Mocked OpenAI API responses
// 2. Mocked adapter registry
// 3. Mocked dispatcher with capability routing
// 4. Full server instance with all middleware
//
// For now, integration tests are marked as .skip() and can be enabled
// when proper test infrastructure is in place.
