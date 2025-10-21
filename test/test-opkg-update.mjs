// Test opkg_update operation on kidsweb instance
import 'dotenv/config';

const API_URL = 'http://192.168.1.195:7777/assistant/api/command';

async function testCommand(text) {
  console.log('\n🧪 Testing command:', text);
  console.log('─'.repeat(60));
  
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });

  const data = await response.json();
  console.log('Response:', JSON.stringify(data, null, 2));
  
  // Print server log excerpt
  console.log('\n📋 Checking server logs...');
  const { exec } = await import('child_process');
  exec('ssh pi@192.168.1.195 "tail -50 ~/assistant-gateway/server.log"', (err, stdout) => {
    if (!err) {
      const lines = stdout.split('\n');
      const toolCallLines = [];
      let capturing = false;
      
      for (const line of lines) {
        if (line.includes('TOOL CALLS')) capturing = true;
        if (capturing) {
          toolCallLines.push(line);
          if (line.includes('Result:')) capturing = false;
        }
      }
      
      if (toolCallLines.length > 0) {
        console.log(toolCallLines.slice(-10).join('\n'));
      }
    }
  });
}

// Test the problematic command
testCommand('aktualizuj zoznam dostupnych balikov');
