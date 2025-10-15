#!/usr/bin/env node

// Test unlimited domain support
import { loadConfig } from './src/core/loader.mjs';
import { pickDomains } from './src/core/router/domain-router.mjs';

async function testUnlimitedDomains() {
  console.log("🧪 Testing unlimited domain support...\n");

  const cfg = await loadConfig();
  
  const testCases = [
    {
      query: "zapni svetlo v obývačke",
      expected: "Single domain (smarthome)"
    },
    {
      query: "blokuj deti na WiFi",  
      expected: "Single domain (kidsweb)"
    },
    {
      query: "server monitoring CPU usage",
      expected: "Single domain (network)"
    },
    {
      query: "všetky systémy report",
      expected: "Multiple domains (all 3: smarthome + kidsweb + network)"
    },
    {
      query: "kompletný prehľad všetkých domén",
      expected: "Multiple domains (all 3: smarthome + kidsweb + network)" 
    },
    {
      query: "svetlo v detskej izbe s blokovaním WiFi",
      expected: "Multiple domains (smarthome + kidsweb)"
    },
    {
      query: "server backup pre deti monitoring s automatizáciou",
      expected: "Multiple domains (all 3 domains - mixed keywords)"
    },
    {
      query: "summary celkového stavu systému",
      expected: "Multiple domains (all 3 via summary keyword)"
    },
    {
      query: "firewall rules pre detský router so svetelnou signalizáciou",
      expected: "All 3 domains (network + kidsweb + smarthome)"
    },
    {
      query: "infraštruktúra administrácia servera",
      expected: "Single domain (network - regex match)"
    }
  ];

  for (const test of testCases) {
    console.log(`📝 Query: "${test.query}"`);
    console.log(`🎯 Expected: ${test.expected}`);
    
    const domains = await pickDomains(test.query, cfg);
    console.log(`✅ Result: [${domains.join(', ')}] (${domains.length} domains)`);
    console.log(`───────────────────────────────────────────────────────\n`);
  }

  console.log("🎉 Unlimited domain test completed!");
}

testUnlimitedDomains().catch(console.error);