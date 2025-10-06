import fs from "fs";
import YAML from "yaml";

function expandEnv(val) {
  if (typeof val === "string") {
    return val.replace(/\$\{([A-Z0-9_]+)(?::-(.*?))?\}/g, (_, v, dflt) => {
      const env = process.env[v];
      return env !== undefined ? env : (dflt !== undefined ? dflt : "${"+v+"}");
    });
  } else if (Array.isArray(val)) return val.map(expandEnv);
  else if (val && typeof val === "object") {
    const o={}; for (const [k,v] of Object.entries(val)) o[k]=expandEnv(v); return o;
  }
  return val;
}

export function loadConfig() {
  const main = YAML.parse(fs.readFileSync("./config/assistant.config.yaml","utf8"));
  const cfg = expandEnv(main);
  cfg.plugins = (cfg.plugins || []).filter(p => p.enabled !== false).map(p => ({
    ...p,
    configResolved: expandEnv(YAML.parse(fs.readFileSync(p.config,"utf8")))
  }));
  return cfg;
}
