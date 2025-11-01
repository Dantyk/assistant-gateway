#!/usr/bin/env node
// scripts/scaffold-plugin.mjs
/**
 * Plugin scaffold generator for assistant-gateway
 * 
 * Usage:
 *   npm run plugin:scaffold my-plugin
 *   node scripts/scaffold-plugin.mjs my-plugin
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// Parse plugin name from args
const pluginName = process.argv[2];

if (!pluginName) {
  console.error('❌ Usage: npm run plugin:scaffold <plugin-name>');
  console.error('   Example: npm run plugin:scaffold my-plugin');
  process.exit(1);
}

// Validate plugin name
if (!/^[a-z0-9_-]+$/.test(pluginName)) {
  console.error('❌ Plugin name must be lowercase alphanumeric with dashes/underscores');
  console.error(`   Got: "${pluginName}"`);
  process.exit(1);
}

console.log(`🔌 Scaffolding plugin: ${pluginName}\n`);

// Target directories
const pluginDir = path.join(ROOT, 'plugins-local', pluginName);
const testDir = path.join(ROOT, 'test');

// Check if plugin already exists
if (fs.existsSync(pluginDir)) {
  console.error(`❌ Plugin "${pluginName}" already exists at: ${pluginDir}`);
  process.exit(1);
}

// Create plugin directory
fs.mkdirSync(pluginDir, { recursive: true });

// 1. Generate plugin.manifest.json
const manifest = {
  $schema: '../../config/schema/plugin.manifest.schema.json',
  name: pluginName,
  version: '1.0.0',
  apiVersion: '^1.0',
  description: `${pluginName} plugin for assistant-gateway`,
  author: 'Your Name',
  capabilities: [
    {
      name: `${pluginName}.example`,
      description: 'Example capability - replace with your own',
      inputSchema: {
        type: 'object',
        properties: {
          input: {
            type: 'string',
            description: 'Example input parameter'
          }
        },
        required: ['input']
      },
      outputSchema: {
        type: 'object',
        properties: {
          result: {
            type: 'string'
          }
        }
      }
    }
  ],
  riskLevel: 'low'
};

const manifestPath = path.join(pluginDir, 'plugin.manifest.json');
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`✅ Created: ${path.relative(ROOT, manifestPath)}`);

// 2. Generate index.mjs
const indexContent = `// plugins-local/${pluginName}/index.mjs
/**
 * ${pluginName} Plugin
 * 
 * TODO: Add plugin description
 */

/**
 * Plugin factory function
 * Called once during plugin loading
 * 
 * @returns {Object} Adapter instance with ops
 */
export function createAdapter() {
  return {
    /**
     * Initialize plugin (optional hook)
     * @param {string} instanceId - Instance identifier
     * @param {Object} config - Instance configuration
     */
    async init(instanceId, config) {
      console.log(\`[${pluginName}] Initialized for instance: \${instanceId}\`);
    },
    
    /**
     * Operations exposed by this plugin
     */
    ops: {
      /**
       * Example operation - replace with your own
       * @param {Object} args - Operation arguments
       * @param {string} args.input - Example input
       * @returns {Object} Result
       */
      example({ input }) {
        if (!input || typeof input !== 'string') {
          throw new Error('Missing or invalid "input" parameter');
        }
        
        // TODO: Implement your logic here
        return {
          result: \`Processed: \${input}\`
        };
      }
    }
  };
}
`;

const indexPath = path.join(pluginDir, 'index.mjs');
fs.writeFileSync(indexPath, indexContent);
console.log(`✅ Created: ${path.relative(ROOT, indexPath)}`);

// 3. Generate README.md
const readmeContent = `# ${pluginName} Plugin

TODO: Add plugin description

## Capabilities

### \`${pluginName}.example\`
TODO: Describe what this capability does

**Input:**
\`\`\`json
{
  "input": "example value"
}
\`\`\`

**Output:**
\`\`\`json
{
  "result": "Processed: example value"
}
\`\`\`

## Risk Level
\`low\` - TODO: Update if higher risk

## Configuration

Create \`config/instances/${pluginName}_test.yaml\`:

\`\`\`yaml
driver: ${pluginName}
description: "${pluginName} test instance"

ops:
  get:
    example: true
\`\`\`

Register in \`config/assistant.yaml\`:

\`\`\`yaml
instances:
  ${pluginName}_test:
    driver: ${pluginName}
    config: ./instances/${pluginName}_test.yaml
\`\`\`

## Testing

\`\`\`bash
# Run conformance tests
npm run test:plugins

# Test via API
curl -X POST http://localhost:7777/api/tool \\
  -H "Content-Type: application/json" \\
  -d '{
    "plugin": "${pluginName}",
    "instance": "${pluginName}_test",
    "op": "example",
    "args": {"input": "test"}
  }'
\`\`\`
`;

const readmePath = path.join(pluginDir, 'README.md');
fs.writeFileSync(readmePath, readmeContent);
console.log(`✅ Created: ${path.relative(ROOT, readmePath)}`);

// 4. Generate conformance test from template
const templatePath = path.join(ROOT, 'test', 'plugin-conformance.template.mjs');
if (!fs.existsSync(templatePath)) {
  console.warn(`⚠️  Template not found: ${templatePath}`);
  console.warn('   Skipping conformance test generation');
} else {
  const template = fs.readFileSync(templatePath, 'utf8');
  const testContent = template.replace(/{{PLUGIN_NAME}}/g, pluginName);
  
  const testPath = path.join(testDir, `plugin-${pluginName}.conformance.mjs`);
  fs.writeFileSync(testPath, testContent);
  console.log(`✅ Created: ${path.relative(ROOT, testPath)}`);
}

console.log(`
🎉 Plugin "${pluginName}" scaffolded successfully!

Next steps:
  1. Edit plugins-local/${pluginName}/index.mjs - implement your logic
  2. Edit plugins-local/${pluginName}/plugin.manifest.json - update capabilities
  3. Create config/instances/${pluginName}_test.yaml - configure instance
  4. Run: npm run test:plugins
  5. Run: npm start

Documentation: See plugins-local/${pluginName}/README.md
`);
