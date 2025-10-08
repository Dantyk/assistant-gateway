// src/core/loader.mjs
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

const ROOT = process.cwd();

export function loadYamlFile(fp) {
  const abs = path.resolve(ROOT, fp);
  const txt = fs.readFileSync(abs, 'utf8');
  return YAML.parse(txt);
}

export function expandEnvInObject(obj) {
  if (obj == null) return obj;
  if (typeof obj === 'string') {
    return obj.replace(/\$\{([A-Z0-9_]+)\}/g, (_, k) => process.env[k] ?? '');
  }
  if (Array.isArray(obj)) return obj.map(v => expandEnvInObject(v));
  if (typeof obj === 'object') {
    const out = {};
    for (const [k,v] of Object.entries(obj)) out[k] = expandEnvInObject(v);
    return out;
  }
  return obj;
}

export function loadConfig() {
  const CAND = ['assistant.config.yaml', 'assistant.config.yml', 'config/assistant.config.yaml'];
  for (const f of CAND) {
    const abs = path.resolve(ROOT, f);
    if (fs.existsSync(abs)) {
      const cfg = loadYamlFile(abs) || {};
      return expandEnvInObject(cfg);
    }
  }
  throw new Error('assistant.config.yaml not found');
}
