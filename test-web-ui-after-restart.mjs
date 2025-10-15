#!/usr/bin/env node

// Test web UI API call simulation

console.log('🧪 Testing Web UI API call simulation...\n');

async function testWebUICall() {
  try {
    console.log('📤 Sending request to web UI endpoint...');
    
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
      console.log('📄 Reply preview:', data.reply?.substring(0, 200) + '...');
    } catch (e) {
      console.log('❌ JSON parse failed:', e.message);
      console.log('📄 Raw response:', text.substring(0, 500));
    }
    
  } catch (error) {
    console.log('❌ Request failed:', error.message);
  }

  const testCases = [
    {
      name: "Basic notes request",
      input: "zobraz všetky poznámky"
    },
    {
      name: "Domain specific notes", 
      input: "vypis poznamky z domeny smarthome"
    },
    {
      name: "Limited notes request",
      input: "ukáž posledných 5 poznámok"
    }
  ];

  for (const test of testCases) {
    console.log(`📝 Test: ${test.name}`);
    console.log(`💬 Input: "${test.input}"`);
    
    await testAPICall(test.input);
    console.log(`${'─'.repeat(50)}\n`);
  }
}

function testAPICall(input) {
  return new Promise((resolve) => {
    const postData = JSON.stringify({ input });

    const options = {
      hostname: 'localhost',
      port: 7777,
      path: '/api/command',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    };

    const req = http.request(options, (res) => {
      let data = '';

      res.on('data', (chunk) => {
        data += chunk;
      });

      res.on('end', () => {
        console.log(`📊 Status: ${res.statusCode}`);
        
        try {
          const parsed = JSON.parse(data);
          
          if (parsed.reply) {
            console.log(`✅ Reply: "${parsed.reply.slice(0, 200)}${parsed.reply.length > 200 ? '...' : ''}"`);
          } else if (parsed.error) {
            console.log(`❌ Error: ${parsed.error}`);
          } else {
            console.log(`📄 Raw: ${JSON.stringify(parsed).slice(0, 200)}...`);
          }
          
        } catch (e) {
          console.log(`❌ Parse error: ${e.message}`);
          console.log(`📄 Raw data: ${data.slice(0, 200)}...`);
        }
        
        resolve();
      });
    });

    req.on('error', (err) => {
      console.error(`❌ Request failed: ${err.message}`);
      resolve();
    });

    // Timeout after 10 seconds
    req.setTimeout(10000, () => {
      console.log('⏰ Request timeout');
      req.destroy();
      resolve();
    });

    req.write(postData);
    req.end();
  });
}

testWebUINotesAfterRestart().catch(console.error);