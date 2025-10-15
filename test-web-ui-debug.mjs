#!/usr/bin/env node

// Debug Web UI request format

import express from 'express';

const app = express();
app.use(express.json());

// Intercept all POST requests to see exact payload
app.post('/assistant/api/command', (req, res) => {
  console.log('🔍 Web UI Request Debug:');
  console.log('Headers:', JSON.stringify(req.headers, null, 2));
  console.log('Body:', JSON.stringify(req.body, null, 2));
  console.log('Body type:', typeof req.body);
  console.log('Input:', req.body?.input);
  console.log('Input type:', typeof req.body?.input);
  console.log('Input length:', req.body?.input?.length);
  console.log('');
  
  // Validate like server does
  const input = req.body?.input;
  if (!input || typeof input !== 'string') {
    console.log('❌ Would return 400: input.required');
    return res.status(400).json({ error: 'input.required' });
  }
  
  console.log('✅ Would be valid request');
  return res.json({ 
    status: 'completed', 
    reply: `DEBUG: Received "${input}" (length: ${input.length})` 
  });
});

const port = 7778;
app.listen(port, () => {
  console.log(`🧪 Debug server running on http://localhost:${port}`);
  console.log('Change web UI to use port 7778 temporarily for debugging');
});