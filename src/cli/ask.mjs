import { loadConfig } from "../core/loader.mjs";
import { semanticQuery } from "../core/semantic/index.mjs";
const q = process.argv.slice(2).join(" ") || "Aká je teplota v obývačke?";
const cfg = loadConfig();
const res = await semanticQuery(cfg, q);
console.log(JSON.stringify(res, null, 2));
