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

/**
 * Resolves config references - if a key's value is a string path to .yaml file,
 * loads that file and replaces the string with the loaded object.
 * @param {object} cfg - Config object with potential file references
 * @returns {object} Config with resolved file references
 */
function resolveConfigReferences(cfg) {
  if (!cfg || typeof cfg !== 'object') return cfg;
  
  const resolved = { ...cfg };
  for (const [key, value] of Object.entries(resolved)) {
    // If value is a string ending with .yaml or .yml, try to load it as config file
    if (typeof value === 'string' && /\.(yaml|yml)$/i.test(value)) {
      try {
        const abs = path.resolve(ROOT, value);
        if (fs.existsSync(abs)) {
          resolved[key] = loadYamlFile(abs);
        }
      } catch (err) {
        // If loading fails, keep original string value (non-breaking)
        console.warn(`Warning: Could not load referenced config file: ${value}`, err.message);
      }
    }
  }
  return resolved;
}

export function loadConfig() {
  const CAND = ['config/assistant.yaml', 'assistant.config.yaml', 'assistant.config.yml'];
  for (const f of CAND) {
    const abs = path.resolve(ROOT, f);
    if (fs.existsSync(abs)) {
      const cfg = loadYamlFile(abs) || {};
      const expanded = expandEnvInObject(cfg);
      return resolveConfigReferences(expanded);
    }
  }
  throw new Error('config/assistant.yaml not found');
}
