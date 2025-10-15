#!/usr/bin/env node
import 'dotenv/config';
import express from 'express';
import { loadConfig } from '../core/loader.mjs';
import { routeByDomain } from '../core/router/domain-router.mjs';
import { routeByInstance } from '../core/router/instance-router.mjs';

const app = express();
app.use(express.json());

// Jednoduché test rozhranie pre Notes systém
app.post('/test-notes', async (req, res) => {
  try {
    const { operation, data } = req.body;
    
    console.log(`\n=== Testing ${operation} ===`);
    
    // Simuluj user input pre routing
    const mockCtx = {
      input: data.query || data.key || 'global notes test',
      domain: 'notes',
      user: { id: 'test-user' }
    };
    
    // Najdi správnu domain
    const domains = await routeByDomain(mockCtx);
    console.log('Selected domains:', domains);
    
    if (domains.length === 0) {
      return res.json({ error: 'No domains found' });
    }
    
    // Najdi správnu inštanciu
    const instances = await routeByInstance(mockCtx, domains[0]);
    console.log('Selected instances:', instances);
    
    if (instances.length === 0) {
      return res.json({ error: 'No instances found' });
    }
    
    // Dynamicky loadni notes adapter
    const { handle } = await import('../plugins/notes-adapter.mjs');
    
    const instanceCfg = instances[0];
    const result = await handle({
      instancePath: instanceCfg.path,
      instanceConfig: instanceCfg.config,
      op: operation,
      args: data
    });
    
    console.log('Result:', result);
    res.json(result);
    
  } catch (error) {
    console.error('Test error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.get('/test-health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

const PORT = process.env.TEST_PORT || 3001;
app.listen(PORT, () => {
  console.log(`🧪 Notes Test Server running on port ${PORT}`);
  console.log(`📝 Test endpoint: POST /test-notes`);
  console.log(`❤️  Health check: GET /test-health`);
  
  console.log(`\nExample requests:`);
  console.log(`curl -X POST http://localhost:${PORT}/test-notes -H "Content-Type: application/json" -d '{"operation": "note_set", "data": {"key": "test.note", "value": "This is a test note"}}'`);
  console.log(`curl -X POST http://localhost:${PORT}/test-notes -H "Content-Type: application/json" -d '{"operation": "notes_semantic_search", "data": {"query": "test", "top_k": 5}}'`);
});