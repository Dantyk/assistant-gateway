// test/test-bm25.mjs - Debug BM25 scoring

import { computeSignals } from '../src/router/signals.mjs';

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
