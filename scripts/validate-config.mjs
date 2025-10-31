#!/usr/bin/env node
/**
 * Validate assistant.yaml against JSON schemas
 * Standalone script that doesn't rely on ajv-cli quirks
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';
import yaml from 'yaml';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const base = path.resolve(__dirname, '..');

// Load schemas
const schemaDir = path.join(base, 'config/schema');
const assistantSchema = JSON.parse(fs.readFileSync(path.join(schemaDir, 'assistant.schema.json'), 'utf8'));
const adapterSchema = JSON.parse(fs.readFileSync(path.join(schemaDir, 'adapter.schema.json'), 'utf8'));
const profileSchema = JSON.parse(fs.readFileSync(path.join(schemaDir, 'profile.schema.json'), 'utf8'));
const capabilitySchema = JSON.parse(fs.readFileSync(path.join(schemaDir, 'capability.schema.json'), 'utf8'));

// Load config
const configPath = path.join(base, 'config/assistant.yaml');
const configYaml = fs.readFileSync(configPath, 'utf8');
const config = yaml.parse(configYaml);

// Initialize AJV
const ajv = new Ajv({
  strict: true,
  allErrors: true,
  verbose: true
});

// Add all schemas
ajv.addSchema(capabilitySchema);
ajv.addSchema(adapterSchema);
ajv.addSchema(profileSchema);
ajv.addSchema(assistantSchema);

// Validate
console.log('🔍 Validating config/assistant.yaml...\n');

const validate = ajv.getSchema('https://example.com/schema/assistant.schema.json');
if (!validate) {
  console.error('❌ Failed to load assistant schema');
  process.exit(1);
}

const valid = validate(config);

if (valid) {
  console.log('✅ Configuration is valid!');
  console.log(`   File: ${configPath}`);
  console.log(`   Adapters: ${config.adapters?.length || 0}`);
  console.log(`   Profiles: ${config.profiles?.length || 0}`);
  process.exit(0);
} else {
  console.error('❌ Configuration validation failed:\n');
  for (const error of validate.errors || []) {
    const path = error.instancePath || '/';
    const message = error.message || 'unknown error';
    const params = error.params ? ` (${JSON.stringify(error.params)})` : '';
    console.error(`   ${path}: ${message}${params}`);
  }
  console.error(`\n   File: ${configPath}`);
  process.exit(1);
}
