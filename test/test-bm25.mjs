// test/test-bm25.mjs - Debug BM25 scoring

const text = "zapni roletu v obývačke";
const keywords = ["roleta","žalúzia"];

const tokens = text.toLowerCase().split(/\s+/);
console.log("Text:", text);
console.log("Tokens:", tokens);
console.log("Keywords:", keywords);

console.log("\n includes test:");
console.log('"roletu".includes("roleta"):', "roletu".includes("roleta"));
console.log('"roleta".includes("roletu"):', "roleta".includes("roletu"));
console.log('"roletu".startsWith("roleta"):', "roletu".startsWith("roleta"));

for (const kw of keywords) {
  const matches = tokens.filter(t => t.includes(kw) || kw.includes(t));
  console.log(`  "${kw}" matches:`, matches);
  const starts = tokens.filter(t => t.startsWith(kw) || kw.startsWith(t));
  console.log(`  "${kw}" startsWith:`, starts);
}
