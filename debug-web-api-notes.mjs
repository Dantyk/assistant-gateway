#!/usr/bin/env node

// Test web UI API call simulation

console.log('🧪 Testing Web UI API call simulation...\n');

async function testWebUICall() {
  try {
    console.log('📤 Sending request to web UI endpoint...');
    
    const { default: fetch } = await import('node-fetch');
    
    const response = await fetch('http://localhost:7777/assistant/api/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: 'zobraz všetky poznámky', thread_id: null })
    });
    
    console.log('📥 Response status:', response.status);
    console.log('📥 Response ok:', response.ok);
    
    const text = await response.text();
    console.log('📥 Response length:', text.length);
    
    try {
      const data = JSON.parse(text);
      console.log('✅ JSON parsed successfully');
      console.log('📄 Status:', data.status);
      if (data.reply) {
        console.log('📄 Reply preview:', data.reply.substring(0, 200) + '...');
      }
      
      // Simulate Web UI logic
      if (!response.ok) {
        console.log('❌ Web UI would show error:', data.error || ('HTTP ' + response.status));
      } else if (data.status === 'completed') {
        console.log('✅ Web UI would show reply successfully');
      } else {
        console.log('⚠️ Web UI would show unexpected status:', data.status);
      }
      
    } catch (e) {
      console.log('❌ JSON parse failed:', e.message);
      console.log('📄 Raw response (first 500):', text.substring(0, 500));
    }
    
  } catch (error) {
    console.log('❌ Request failed:', error.message);
  }
}

testWebUICall().catch(console.error);