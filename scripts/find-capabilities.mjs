#!/usr/bin/env node
/**
 * Capability finder - scan repository for capability identifier candidates
 * 
 * Searches for strings matching capability patterns in:
 * - Source code (.mjs, .js)
 * - YAML configs (capabilities arrays)
 * - Plugin manifests (plugin.manifest.json)
 * - OpenAPI specs
 * 
 * Output: tmp/capability-report.json + stdout table
 * 
 * Usage: npm run caps:find
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// Directories to scan
const SCAN_DIRS = ['src', 'config', 'plugins-local', 'openapi', 'test'];

// Patterns to exclude
const EXCLUDE_PATTERNS = [
  /node_modules/,
  /dist/,
  /build/,
  /\.git/,
  /vectors\.db/,
  /\.db$/,
  /data\//,
  /secrets\//,
  /models\//
];

// File extensions to scan
const EXTENSIONS = ['.mjs', '.js', '.json', '.yaml', '.yml'];

// Capability pattern heuristics
const CAP_PATTERNS = {
  // Quoted strings that look like capabilities
  // Match: "lights.set", 'net_list', "wifi.password", "notes.*"
  quoted: /"([a-z0-9._*-]+)"|'([a-z0-9._*-]+)'/g,
  
  // Unquoted in YAML (under capabilities:)
  yaml: /^([a-z0-9._*-]+)$/
};

/**
 * Check if path should be excluded
 */
function shouldExclude(filePath) {
  const rel = path.relative(ROOT, filePath);
  return EXCLUDE_PATTERNS.some(p => p.test(rel));
}

/**
 * Recursively find all files with target extensions
 */
function findFiles(dir, results = []) {
  if (!fs.existsSync(dir)) return results;
  
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    
    if (shouldExclude(fullPath)) continue;
    
    if (entry.isDirectory()) {
      findFiles(fullPath, results);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name);
      if (EXTENSIONS.includes(ext)) {
        results.push(fullPath);
      }
    }
  }
  
  return results;
}

/**
 * Extract capability candidates from file content
 */
function extractCapabilities(filePath, content) {
  const candidates = new Set();
  const ext = path.extname(filePath);
  
  // YAML files - check for capabilities arrays
  if (['.yaml', '.yml'].includes(ext)) {
    try {
      const doc = yaml.load(content);
      findYamlCapabilities(doc, candidates);
    } catch (err) {
      // Skip invalid YAML
    }
  }
  
  // JSON files - check plugin.manifest.json format
  if (ext === '.json' && filePath.includes('plugin.manifest.json')) {
    try {
      const manifest = JSON.parse(content);
      if (manifest.capabilities && Array.isArray(manifest.capabilities)) {
        for (const cap of manifest.capabilities) {
          if (cap.name && typeof cap.name === 'string') {
            candidates.add(cap.name);
          }
        }
      }
    } catch (err) {
      // Skip invalid JSON
    }
  }
  
  // All files - extract quoted strings matching pattern
  const quotedMatches = content.matchAll(CAP_PATTERNS.quoted);
  for (const match of quotedMatches) {
    const candidate = match[1] || match[2];
    if (candidate && looksLikeCapability(candidate)) {
      candidates.add(candidate);
    }
  }
  
  return Array.from(candidates);
}

/**
 * Recursively find capabilities in YAML structure
 */
function findYamlCapabilities(obj, results) {
  if (typeof obj !== 'object' || obj === null) return;
  
  // Check if this is a capabilities array
  if (obj.capabilities && Array.isArray(obj.capabilities)) {
    for (const cap of obj.capabilities) {
      if (typeof cap === 'string' && looksLikeCapability(cap)) {
        results.add(cap);
      }
    }
  }
  
  // Recurse into nested objects/arrays
  for (const value of Object.values(obj)) {
    if (typeof value === 'object' && value !== null) {
      findYamlCapabilities(value, results);
    }
  }
}

/**
 * Heuristic to determine if string looks like a capability identifier
 * 
 * Criteria:
 * - 3-50 chars
 * - Lowercase alphanumeric with dots, underscores, wildcards, hyphens
 * - Contains at least one dot or underscore (not just plain word)
 * - Exclude common false positives (file extensions, URLs, etc.)
 */
function looksLikeCapability(str) {
  if (!str || str.length < 3 || str.length > 50) return false;
  
  // Must match basic pattern
  if (!/^[a-z0-9._*-]+$/.test(str)) return false;
  
  // Exclude common false positives
  const FALSE_POSITIVES = [
    /^\d+\.\d+$/,              // Version numbers (1.0, 2.5)
    /^https?:/,                // URLs
    /^localhost/,              // Hostnames
    /\.(com|org|net|io|json|yaml|yml|mjs|js)$/,  // Extensions/domains
    /^www\./,                  // Web addresses
    /^api\./,                  // API endpoints without resource
    /^v\d+/,                   // Version prefixes (v1, v2)
    /node_modules/,            // Package paths
    /package\.json/,
    /README\.md/
  ];
  
  if (FALSE_POSITIVES.some(p => p.test(str))) return false;
  
  // Must contain structure indicator (dot or underscore)
  if (!/[._]/.test(str)) return false;
  
  return true;
}

/**
 * Main scanner
 */
async function scan() {
  console.log('🔍 Scanning repository for capability identifiers...\n');
  
  const allCandidates = new Map(); // candidate -> [locations]
  
  // Scan target directories
  for (const dir of SCAN_DIRS) {
    const fullDir = path.join(ROOT, dir);
    const files = findFiles(fullDir);
    
    console.log(`📁 Scanning ${dir}/ (${files.length} files)`);
    
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      const caps = extractCapabilities(file, content);
      
      for (const cap of caps) {
        if (!allCandidates.has(cap)) {
          allCandidates.set(cap, []);
        }
        const relPath = path.relative(ROOT, file).replace(/\\/g, '/');
        allCandidates.get(cap).push(relPath);
      }
    }
  }
  
  // Sort by frequency (most used first)
  const sorted = Array.from(allCandidates.entries())
    .map(([cap, locations]) => ({
      capability: cap,
      count: locations.length,
      locations: [...new Set(locations)] // Deduplicate
    }))
    .sort((a, b) => b.count - a.count);
  
  // Write JSON report
  const tmpDir = path.join(ROOT, 'tmp');
  if (!fs.existsSync(tmpDir)) {
    fs.mkdirSync(tmpDir, { recursive: true });
  }
  
  const reportPath = path.join(tmpDir, 'capability-report.json');
  fs.writeFileSync(reportPath, JSON.stringify({
    generated: new Date().toISOString(),
    total_unique: sorted.length,
    capabilities: sorted
  }, null, 2));
  
  console.log(`\n✅ Found ${sorted.length} unique capability candidates\n`);
  
  // Print table
  console.log('┌─────────────────────────────────────────┬───────┐');
  console.log('│ Capability                              │ Count │');
  console.log('├─────────────────────────────────────────┼───────┤');
  
  for (const item of sorted.slice(0, 50)) { // Top 50
    const cap = item.capability.padEnd(39);
    const count = String(item.count).padStart(5);
    console.log(`│ ${cap} │ ${count} │`);
  }
  
  if (sorted.length > 50) {
    console.log(`│ ... (${sorted.length - 50} more)                              │       │`);
  }
  
  console.log('└─────────────────────────────────────────┴───────┘\n');
  
  console.log(`📄 Full report saved to: tmp/capability-report.json`);
  console.log(`\n💡 Next steps:`);
  console.log(`   1. Review the report and identify capabilities to normalize`);
  console.log(`   2. Create capability-map.json with { "old": "plugin.resource.action" }`);
  console.log(`   3. Run: npm run caps:apply\n`);
}

// Run
scan().catch(err => {
  console.error('❌ Error:', err);
  process.exit(1);
});
