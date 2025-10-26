// test/legacy/test-bm25.mjs - Debug BM25 scoring
// 
// ⚠️ DEPRECATED: This test uses legacy domain-based routing with signals (keywords, regex).
// Modern approach uses capability-based routing via planner.mjs.
//
// This file is kept for reference only and may be removed in future versions.
// For capability-based routing tests, see:
//   - test/test-planner.mjs
//   - test/router-cli.mjs --msg "text"
//
// Migration notes:
//   - OLD: Domain signals (keywords, regex, capabilities)
//   - NEW: Capability matching via adapter getCapabilities() + semantic search

import { computeSignals } from '../../src/router/signals.mjs';

console.warn('⚠️  DEPRECATED: BM25 domain signals are deprecated. Use capability-based planner instead.\n');

const text = "zapni svetlo v kuchyni";
const domain = {
  name: "my-smarthome",
  signals: {
    keywords: {
      positive: ["svetlo","svetlá","žiarovka"],
      negative: ["wifi","ssid"]
    },
    regex: ['(zapni|vypni)\\s+(svetlo|svetl[oa])'],
    capabilities: {
      allow: ["lights"],
      deny: []
    }
  }
};

console.log("Text:", text);
console.log("Domain:", domain.name);
console.log("\nSignals result:");
const result = computeSignals(text, domain);
console.log(JSON.stringify(result, null, 2));
