#!/usr/bin/env node
/**
 * Apply capability mapping - safe text replacement across codebase
 * 
 * Reads capability-map.json and replaces old capability names with new ones.
 * 
 * Safety:
 * - Dry-run mode by default (use --apply to actually write files)
 * - Excludes node_modules, dist, build, .git
 * - Only touches .mjs, .js, .json, .yaml, .yml files
 * - Preserves formatting (no reformatting)
 * - Reports what would change
 * 
 * Usage: 
 *   npm run caps:apply                 # Dry-run (default)
 *   npm run caps:apply -- --apply       # Actually apply changes
 *   node scripts/apply-capability-map.mjs custom-map.json --apply
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// Parse args
const args = process.argv.slice(2);
const mapFile = args.find(a => !a.startsWith('--')) || 'capability-map.json';
const shouldApply = args.includes('--apply');

// Directories to process
const TARGET_DIRS = ['src', 'config', 'plugins-local', 'openapi', 'test', 'prompts'];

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
  /models\//,
  /tmp\//
];

// File extensions to process
const EXTENSIONS = ['.mjs', '.js', '.json', '.yaml', '.yml', '.md'];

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
 * Apply mapping to file content
 * Returns { modified: boolean, newContent: string, replacements: number }
 */
function applyMapping(content, mapping) {
  let newContent = content;
  let totalReplacements = 0;
  
  for (const [oldCap, newCap] of Object.entries(mapping)) {
    // Escape special regex chars in old capability
    const escaped = oldCap.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    
    // Match with word boundaries and quotes
    // This matches: "oldCap", 'oldCap', and standalone oldCap in YAML/JSON
    const patterns = [
      new RegExp(`"${escaped}"`, 'g'),          // Double quotes
      new RegExp(`'${escaped}'`, 'g'),          // Single quotes
      new RegExp(`([\\s:])(${escaped})([\\s,\\]])`, 'g')  // YAML/JSON unquoted
    ];
    
    for (const pattern of patterns) {
      const before = newContent;
      
      if (pattern.source.includes('([\\s:]')) {
        // Pattern with capture groups (YAML unquoted)
        newContent = newContent.replace(pattern, `$1${newCap}$3`);
      } else {
        // Simple quoted patterns
        const quote = pattern.source.includes('"') ? '"' : "'";
        newContent = newContent.replace(pattern, `${quote}${newCap}${quote}`);
      }
      
      // Count replacements
      const matches = before.match(pattern);
      if (matches) {
        totalReplacements += matches.length;
      }
    }
  }
  
  return {
    modified: newContent !== content,
    newContent,
    replacements: totalReplacements
  };
}

/**
 * Main application logic
 */
async function apply() {
  console.log('🔧 Capability Mapping Tool\n');
  
  // Load mapping file
  const mapPath = path.isAbsolute(mapFile) ? mapFile : path.join(ROOT, mapFile);
  
  if (!fs.existsSync(mapPath)) {
    console.error(`❌ Mapping file not found: ${mapFile}`);
    console.error(`\nCreate ${mapFile} with format:`);
    console.error(`{`);
    console.error(`  "old_capability": "plugin.resource.action",`);
    console.error(`  "another.old": "plugin.resource.action"`);
    console.error(`}\n`);
    process.exit(1);
  }
  
  let mapping;
  try {
    mapping = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
  } catch (err) {
    console.error(`❌ Invalid JSON in ${mapFile}:`, err.message);
    process.exit(1);
  }
  
  console.log(`📋 Loaded ${Object.keys(mapping).length} mappings from ${mapFile}`);
  console.log(`🔍 Mode: ${shouldApply ? 'APPLY (writing files)' : 'DRY-RUN (preview only)'}\n`);
  
  // Find all target files
  const allFiles = [];
  for (const dir of TARGET_DIRS) {
    const fullDir = path.join(ROOT, dir);
    findFiles(fullDir, allFiles);
  }
  
  console.log(`📁 Processing ${allFiles.length} files...\n`);
  
  // Process files
  const stats = {
    total: allFiles.length,
    modified: 0,
    unchanged: 0,
    errors: 0,
    totalReplacements: 0
  };
  
  const changedFiles = [];
  
  for (const file of allFiles) {
    try {
      const content = fs.readFileSync(file, 'utf8');
      const result = applyMapping(content, mapping);
      
      if (result.modified) {
        stats.modified++;
        stats.totalReplacements += result.replacements;
        
        const relPath = path.relative(ROOT, file).replace(/\\/g, '/');
        changedFiles.push({ path: relPath, replacements: result.replacements });
        
        if (shouldApply) {
          fs.writeFileSync(file, result.newContent, 'utf8');
        }
      } else {
        stats.unchanged++;
      }
    } catch (err) {
      stats.errors++;
      console.error(`❌ Error processing ${file}: ${err.message}`);
    }
  }
  
  // Print summary
  console.log('\n' + '═'.repeat(60));
  console.log('📊 SUMMARY');
  console.log('═'.repeat(60));
  console.log(`Total files:        ${stats.total}`);
  console.log(`Modified:           ${stats.modified} (${stats.totalReplacements} replacements)`);
  console.log(`Unchanged:          ${stats.unchanged}`);
  console.log(`Errors:             ${stats.errors}`);
  console.log('═'.repeat(60) + '\n');
  
  if (changedFiles.length > 0) {
    console.log('📝 Changed files:');
    for (const file of changedFiles.slice(0, 20)) {
      console.log(`   ${file.path} (${file.replacements} replacements)`);
    }
    
    if (changedFiles.length > 20) {
      console.log(`   ... and ${changedFiles.length - 20} more files\n`);
    }
  }
  
  if (!shouldApply && stats.modified > 0) {
    console.log('\n⚠️  DRY-RUN mode: No files were modified.');
    console.log('💡 Run with --apply flag to actually write changes:\n');
    console.log(`   npm run caps:apply -- --apply\n`);
  } else if (shouldApply && stats.modified > 0) {
    console.log('\n✅ Changes applied successfully!');
    console.log('\n⚠️  IMPORTANT: Update these manually:');
    console.log('   - config/security.yaml (ABAC policies)');
    console.log('   - Plugin manifests (capabilities arrays)');
    console.log('   - Test fixtures and mock data\n');
  } else {
    console.log('\n✅ No changes needed - all capabilities already normalized!\n');
  }
}

// Run
apply().catch(err => {
  console.error('❌ Fatal error:', err);
  process.exit(1);
});
