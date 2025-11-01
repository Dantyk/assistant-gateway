// src/core/plugins/loader.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';
import semver from 'semver';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GATEWAY_PLUGIN_API = '1.0.0';

/**
 * Load and validate plugin manifest
 */
function loadManifest(manifestPath) {
  if (!fs.existsSync(manifestPath)) {
    return null;
  }
  
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  
  // Validate schema
  const ajv = new Ajv({ allErrors: true, strict: false });
  const schemaPath = path.resolve(process.cwd(), 'config/schema/plugin.manifest.schema.json');
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  const validate = ajv.compile(schema);
  
  if (!validate(manifest)) {
    throw new Error(`Invalid plugin manifest: ${JSON.stringify(validate.errors)}`);
  }
  
  // Check API version compatibility
  if (!semver.satisfies(GATEWAY_PLUGIN_API, manifest.apiVersion)) {
    throw new Error(
      `Plugin ${manifest.name} requires API ${manifest.apiVersion}, but gateway is ${GATEWAY_PLUGIN_API}`
    );
  }
  
  return manifest;
}

/**
 * Discover builtin plugins from src/plugins/*
 */
function discoverBuiltins() {
  const pluginsDir = path.resolve(process.cwd(), 'src/plugins');
  const plugins = [];
  
  if (!fs.existsSync(pluginsDir)) {
    return plugins;
  }
  
  const entries = fs.readdirSync(pluginsDir, { withFileTypes: true });
  
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    
    const pluginPath = path.join(pluginsDir, entry.name);
    const manifestPath = path.join(pluginPath, 'plugin.manifest.json');
    const indexPath = path.join(pluginPath, 'index.mjs');
    
    if (fs.existsSync(manifestPath) && fs.existsSync(indexPath)) {
      plugins.push({
        type: 'builtin',
        name: entry.name,
        path: pluginPath,
        manifestPath,
        indexPath
      });
    }
  }
  
  return plugins;
}

/**
 * Discover local plugins from plugins-local/*
 */
function discoverLocal() {
  const localDir = path.resolve(process.cwd(), 'plugins-local');
  const plugins = [];
  
  if (!fs.existsSync(localDir)) {
    return plugins;
  }
  
  const entries = fs.readdirSync(localDir, { withFileTypes: true });
  
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    
    const pluginPath = path.join(localDir, entry.name);
    const manifestPath = path.join(pluginPath, 'plugin.manifest.json');
    const indexPath = path.join(pluginPath, 'index.mjs');
    
    if (fs.existsSync(manifestPath) && fs.existsSync(indexPath)) {
      plugins.push({
        type: 'local',
        name: entry.name,
        path: pluginPath,
        manifestPath,
        indexPath
      });
    }
  }
  
  return plugins;
}

/**
 * Discover npm plugins from node_modules/agw-plugin-*
 */
function discoverNpm() {
  const nodeModules = path.resolve(process.cwd(), 'node_modules');
  const plugins = [];
  
  if (!fs.existsSync(nodeModules)) {
    return plugins;
  }
  
  const entries = fs.readdirSync(nodeModules, { withFileTypes: true });
  
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith('agw-plugin-')) continue;
    
    const pluginPath = path.join(nodeModules, entry.name);
    const manifestPath = path.join(pluginPath, 'plugin.manifest.json');
    const indexPath = path.join(pluginPath, 'index.mjs');
    
    if (fs.existsSync(manifestPath) && fs.existsSync(indexPath)) {
      plugins.push({
        type: 'npm',
        name: entry.name.replace('agw-plugin-', ''),
        path: pluginPath,
        manifestPath,
        indexPath
      });
    }
  }
  
  return plugins;
}

/**
 * Load all plugins and build registry
 */
export async function loadAllPlugins() {
  const candidates = [
    ...discoverBuiltins(),
    ...discoverLocal(),
    ...discoverNpm()
  ];
  
  const byName = new Map();
  const byCapability = new Map();
  
  for (const candidate of candidates) {
    try {
      // Load and validate manifest
      const manifest = loadManifest(candidate.manifestPath);
      if (!manifest) {
        console.warn(`[plugin-loader] Skipping ${candidate.name}: no manifest`);
        continue;
      }
      
      // Dynamic import (use pathToFileURL for proper Windows UNC path handling)
      const { pathToFileURL } = await import('node:url');
      const absIndexPath = path.resolve(candidate.indexPath);
      const indexUrl = pathToFileURL(absIndexPath).href;
      const module = await import(indexUrl);
      
      if (!module.createAdapter || typeof module.createAdapter !== 'function') {
        throw new Error(`Plugin ${manifest.name} must export createAdapter() function`);
      }
      
      // Check capability collisions
      for (const cap of manifest.capabilities) {
        if (byCapability.has(cap.name)) {
          const existing = byCapability.get(cap.name);
          throw new Error(
            `Capability collision: "${cap.name}" provided by both ${existing.plugin} and ${manifest.name}`
          );
        }
        
        byCapability.set(cap.name, {
          plugin: manifest.name,
          version: manifest.version,
          capability: cap
        });
      }
      
      // Register plugin
      byName.set(manifest.name, {
        manifest,
        module,
        source: candidate.type,
        path: candidate.path
      });
      
      console.log(
        `[plugin-loader] Loaded ${candidate.type} plugin: ${manifest.name}@${manifest.version} ` +
        `(${manifest.capabilities.length} capabilities, risk: ${manifest.riskLevel})`
      );
      
    } catch (err) {
      console.error(`[plugin-loader] Failed to load ${candidate.name}:`, err.message);
      throw err; // fail-fast
    }
  }
  
  return { byName, byCapability };
}
