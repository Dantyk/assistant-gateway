#!/usr/bin/env node

// Test specific queries that cause confusion in web UI

import fetch from 'node-fetch';

const BASE_URL = 'http://localhost:7777';

async function testWebUIQueries() {
  console.log('🧪 Testing specific Web UI queries that cause confusion...\n');
  
  const queries = [
    {
      name: "Query 1: poznámky z domény kidsweb",
      input: "poznámky z domény kidsweb"
    },
    {
      name: "Query 2: všetky poznámky zo všetkých domén, detailne vypísané",  
      input: "všetky poznámky zo všetkých domén, detailne vypísané"
    },
    {
      name: "Query 3: vsetky poznamky zo vsetkych domen, detailne vypisane",
      input: "vsetky poznamky zo vsetkych domen, detailne vypisane"
    }
  ];
  
  for (const query of queries) {
    console.log(`🔍 ${query.name}`);
    console.log(`📝 Input: "${query.input}"`);
    
    try {
      const response = await fetch(`${BASE_URL}/api/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: query.input })
      });
      
      if (!response.ok) {
        console.log(`❌ HTTP ${response.status}: ${response.statusText}`);
        continue;
      }
      
      const result = await response.json();
      console.log(`✅ Status: ${result.status}`);
      
      if (result.reply) {
        // Parse domains from reply structure
        const domains = result.reply.split('### ').filter(part => part.trim()).map(part => {
          const lines = part.split('\\n');
          return lines[0].trim();
        });
        console.log(`📊 Domains responded: ${domains.join(', ')}`);
        
        // Show first 200 chars of reply
        const preview = result.reply.length > 200 ? 
          result.reply.substring(0, 200) + '...' : 
          result.reply;
        console.log(`📖 Reply preview: ${preview}`);
      }
      
    } catch (error) {
      console.log(`❌ Error: ${error.message}`);
    }
    
    console.log(''); // separator
  }
}

testWebUIQueries();