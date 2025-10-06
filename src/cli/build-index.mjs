import { loadConfig } from "../core/loader.mjs";
import { buildIndex } from "../core/semantic/index.mjs";
const cfg = loadConfig();
const n = await buildIndex(cfg);
console.log(`Index built: ${n} candidates → vecdb/index.json`);
