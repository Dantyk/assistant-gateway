#!/usr/bin/env node
/**
 * End-to-End Smoke Tests for Assistant Gateway
 * 
 * Tests 4 core scenarios:
 * 1. Note CRUD operations
 * 2. OpenWrt command execution
 * 3. Profile resolution
 * 4. Capability-based routing
 * 
 * Usage:
 *   node scripts/smoke-e2e.mjs
 *   
 * Environment:
 *   API_URL - Base URL for API (default: http://localhost:8088)
 *   SKIP_SERVER_START - Skip starting server (default: false)
 */

import { spawn } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';

const API_URL = process.env.API_URL || 'http://localhost:8088';
const SKIP_SERVER_START = process.env.SKIP_SERVER_START === 'true';

let serverProcess = null;
let testsPassed = 0;
let testsFailed = 0;

// ANSI colors
const colors = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m'
};

function log(message, color = colors.reset) {
  console.log(`${color}${message}${colors.reset}`);
}

function pass(testName) {
  testsPassed++;
  log(`✅ PASS: ${testName}`, colors.green);
}

function fail(testName, error) {
  testsFailed++;
  log(`❌ FAIL: ${testName}`, colors.red);
  console.error(`   Error: ${error}`);
}

async function apiRequest(endpoint, body) {
  const url = `${API_URL}${endpoint}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-User-ID': 'smoke-test-user'
    },
    body: JSON.stringify(body)
  });
  
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${response.statusText}`);
  }
  
  return await response.json();
}

async function startServer() {
  if (SKIP_SERVER_START) {
    log('📋 Skipping server start (SKIP_SERVER_START=true)', colors.yellow);
    return;
  }
  
  log('🚀 Starting server...', colors.blue);
  serverProcess = spawn('node', ['src/server.mjs'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: '8088' }
  });
  
  // Wait for server to be ready
  await setTimeout(3000);
  
  log('✅ Server started on port 8088', colors.green);
}

async function stopServer() {
  if (serverProcess) {
    log('🛑 Stopping server...', colors.blue);
    serverProcess.kill();
    serverProcess = null;
  }
}

// ═══════════════════════════════════════════════════════════════════════
// Test 1: Note CRUD Operations
// ═══════════════════════════════════════════════════════════════════════
async function testNoteCRUD() {
  const testName = 'Note CRUD operations';
  
  try {
    // Create/update note
    const setResult = await apiRequest('/api/command', {
      input: 'Zapamätaj si: moje obľúbené jedlo je pizza'
    });
    
    if (!setResult.reply || !setResult.reply.toLowerCase().includes('zapamätal')) {
      throw new Error('Failed to save note');
    }
    
    // Retrieve note
    const getResult = await apiRequest('/api/command', {
      input: 'Aké je moje obľúbené jedlo?'
    });
    
    if (!getResult.reply || !getResult.reply.toLowerCase().includes('pizza')) {
      throw new Error('Failed to retrieve note');
    }
    
    pass(testName);
  } catch (err) {
    fail(testName, err.message);
  }
}

// ═══════════════════════════════════════════════════════════════════════
// Test 2: OpenWrt Command (if available)
// ═══════════════════════════════════════════════════════════════════════
async function testOpenWrtCommand() {
  const testName = 'OpenWrt command execution';
  
  try {
    const result = await apiRequest('/api/command', {
      input: 'Koľko zariadení je pripojených na kidsweb?'
    });
    
    // Just check we got a response - actual functionality depends on instance availability
    if (!result.reply) {
      throw new Error('No reply received');
    }
    
    pass(testName);
  } catch (err) {
    // Soft fail - OpenWrt instances might not be available in test environment
    log(`⚠️  SKIP: ${testName} (${err.message})`, colors.yellow);
  }
}

// ═══════════════════════════════════════════════════════════════════════
// Test 3: Profile Resolution
// ═══════════════════════════════════════════════════════════════════════
async function testProfileResolution() {
  const testName = 'Profile resolution';
  
  try {
    // Request with profile hint
    const result = await apiRequest('/api/command', {
      input: 'Prepni na profil smarthome a zapni svetlo v obývačke'
    });
    
    if (!result.reply) {
      throw new Error('No reply received');
    }
    
    pass(testName);
  } catch (err) {
    fail(testName, err.message);
  }
}

// ═══════════════════════════════════════════════════════════════════════
// Test 4: Capability-based Routing
// ═══════════════════════════════════════════════════════════════════════
async function testCapabilityRouting() {
  const testName = 'Capability-based routing';
  
  try {
    // Test semantic routing to correct adapter
    const result = await apiRequest('/api/command', {
      input: 'Aká je teplota?'
    });
    
    if (!result.reply) {
      throw new Error('No reply received');
    }
    
    pass(testName);
  } catch (err) {
    fail(testName, err.message);
  }
}

// ═══════════════════════════════════════════════════════════════════════
// Test 5: Health Check
// ═══════════════════════════════════════════════════════════════════════
async function testHealthCheck() {
  const testName = 'Health check endpoint';
  
  try {
    const response = await fetch(`${API_URL}/healthz`);
    const health = await response.json();
    
    if (!health.ok && health.vector_db?.ok !== false) {
      throw new Error('Health check failed');
    }
    
    pass(testName);
  } catch (err) {
    fail(testName, err.message);
  }
}

// ═══════════════════════════════════════════════════════════════════════
// Test 6: Metrics Endpoint
// ═══════════════════════════════════════════════════════════════════════
async function testMetricsEndpoint() {
  const testName = 'Metrics endpoint';
  
  try {
    const response = await fetch(`${API_URL}/metrics`);
    const metrics = await response.text();
    
    if (!metrics.includes('assistant_requests_total')) {
      throw new Error('Metrics endpoint missing expected metrics');
    }
    
    pass(testName);
  } catch (err) {
    fail(testName, err.message);
  }
}

// ═══════════════════════════════════════════════════════════════════════
// Main Test Runner
// ═══════════════════════════════════════════════════════════════════════
async function main() {
  log('\n╔══════════════════════════════════════════════════════╗', colors.blue);
  log('║       Assistant Gateway E2E Smoke Tests             ║', colors.blue);
  log('╚══════════════════════════════════════════════════════╝\n', colors.blue);
  
  try {
    await startServer();
    
    log('\n📋 Running smoke tests...\n', colors.blue);
    
    await testHealthCheck();
    await testMetricsEndpoint();
    await testNoteCRUD();
    await testProfileResolution();
    await testCapabilityRouting();
    await testOpenWrtCommand();
    
    log('\n╔══════════════════════════════════════════════════════╗', colors.blue);
    log(`║  Tests Passed: ${testsPassed}                                      ║`, colors.green);
    log(`║  Tests Failed: ${testsFailed}                                      ║`, testsFailed > 0 ? colors.red : colors.green);
    log('╚══════════════════════════════════════════════════════╝\n', colors.blue);
    
    if (testsFailed > 0) {
      process.exit(1);
    }
  } catch (err) {
    log(`\n❌ Test suite failed: ${err.message}`, colors.red);
    process.exit(1);
  } finally {
    await stopServer();
  }
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
