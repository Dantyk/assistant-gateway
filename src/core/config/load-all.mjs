// @ts-check
/**
 * Configuration loader with deep merge support
 * Loads assistant.yaml (required), security.yaml (optional), runtime.yaml (optional)
 * and merges them with appropriate precedence.
 */

import fs from 'node:fs';
import path from 'node:path';
import yaml from 'yaml';

/**
 * Expand environment variables in object (recursive)
 * @param {any} obj - Object to expand
 * @returns {any} Expanded object
 */
function expandEnvInObject(obj) {
  if (obj == null) return obj;
  if (typeof obj === 'string') {
    return obj.replace(/\$\{([A-Z0-9_]+)\}/g, (_, k) => process.env[k] ?? '');
  }
  if (Array.isArray(obj)) return obj.map(v => expandEnvInObject(v));
  if (typeof obj === 'object') {
    /** @type {Record<string, any>} */
    const out = {};
    for (const [k,v] of Object.entries(obj)) out[k] = expandEnvInObject(v);
    return out;
  }
  return obj;
}

/**
 * Load and parse a YAML file with environment variable expansion
 * @param {string} filePath - Absolute path to YAML file
 * @returns {object|null} Parsed config or null if file doesn't exist
 */
function loadYamlFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = yaml.parse(raw);
  return expandEnvInObject(parsed);
}

/**
 * Deep merge two objects with source taking precedence
 * @param {Record<string, any>} target - Base object
 * @param {Record<string, any>} source - Object to merge (takes precedence)
 * @returns {Record<string, any>} Merged object
 */
function deepMerge(target, source) {
  /** @type {Record<string, any>} */
  const result = { ...target };
  
  for (const key of Object.keys(source)) {
    if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
      // Recursive merge for nested objects
      result[key] = deepMerge(result[key] || {}, source[key]);
    } else {
      // Direct override for primitives and arrays
      result[key] = source[key];
    }
  }
  
  return result;
}

/**
 * Load all configuration files and merge them
 * @param {string} [configDir='./config'] - Directory containing config files
 * @returns {Record<string, any>} Merged configuration with __sources metadata
 */
export function loadAllConfigs(configDir = './config') {
  const assistantPath = path.join(configDir, 'assistant.yaml');
  const securityPath = path.join(configDir, 'security.yaml');
  const runtimePath = path.join(configDir, 'runtime.yaml');
  
  // Assistant config is required
  const assistant = loadYamlFile(assistantPath);
  if (!assistant) {
    throw new Error(`Required configuration file not found: ${assistantPath}`);
  }
  
  // Security and runtime are optional
  const security = loadYamlFile(securityPath);
  const runtime = loadYamlFile(runtimePath);
  
  // Start with assistant as base
  /** @type {Record<string, any>} */
  let merged = { ...assistant };
  
  // Merge security (overrides assistant for security keys)
  if (security) {
    merged = deepMerge(merged, security);
  }
  
  // Merge runtime (overrides assistant for runtime keys)
  if (runtime) {
    merged = deepMerge(merged, runtime);
  }
  
  // Add metadata about loaded sources
  merged.__sources = {
    assistant: true,
    security: !!security,
    runtime: !!runtime
  };
  
  return merged;
}

/**
 * Check if configuration has required sections
 * @param {Record<string, any>} cfg - Configuration object
 * @returns {boolean} True if config is ready for use
 */
export function isReadyConfig(cfg) {
  return !!(cfg?.adapters && cfg?.profiles);
}
