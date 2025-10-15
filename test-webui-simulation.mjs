#!/usr/bin/env node

// Simple Web UI simulation test

import http from 'node:http';

console.log('🧪 Testing Web UI endpoint...\n');

const postData = JSON.stringify({
  input: "zobraz vsetky poznamky", 
  thread_id: null
});

const options = {
  hostname: 'localhost',
  port: 7777,
  path: '/assistant/api/command',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(postData)
  }
};

console.log('📤 Sending request...');

const req = http.request(options, (res) => {
  console.log(`📊 Status: ${res.statusCode}`);
  
  let data = '';
  res.on('data', (chunk) => {
    data += chunk;
  });
  
  res.on('end', () => {
    console.log('📖 Response:');
    try {
      const json = JSON.parse(data);
      console.log(JSON.stringify(json, null, 2));
      
      if (res.statusCode === 200) {
        console.log('\n✅ SUCCESS: Web UI should work now!');
      } else {
        console.log('\n❌ ERROR: This explains Web UI problem');
      }
    } catch (e) {
      console.log('Raw response:', data);
    }
  });
});

req.on('error', (e) => {
  console.log(`❌ Error: ${e.message}`);
});

req.write(postData);
req.end();