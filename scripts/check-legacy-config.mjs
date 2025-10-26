#!/usr/bin/env node
// scripts/check-legacy-config.mjs
// Guards against legacy domain-based config keys in assistant.yaml

import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

const CONFIG_FILE = path.resolve(process.cwd(), 'config/assistant.yaml');

console.log('🔍 Checking for legacy config keys in assistant.yaml...');

if (!fs.existsSync(CONFIG_FILE)) {
  console.error(`❌ Config file not found: ${CONFIG_FILE}`);
  process.exit(1);
}

const configText = fs.readFileSync(CONFIG_FILE, 'utf8');
const config = YAML.parse(configText);

const errors = [];
const warnings = [];

// Check for legacy auth.policies.domains
if (config.auth?.policies?.domains) {
  errors.push('auth.policies.domains is deprecated. Use acl.roles.{role}.allow_capabilities instead.');
}

// Check for legacy auth.policies.instances
if (config.auth?.policies?.instances) {
  errors.push('auth.policies.instances is deprecated. Use acl.roles.{role}.allow_capabilities instead.');
}

// Check for legacy auth.enforcement
if (config.auth?.enforcement) {
  warnings.push('auth.enforcement is deprecated. ACL is always enforced via acl.roles.');
}

// Check for legacy domains_router
if (config.domains_router) {
  errors.push('domains_router is deprecated. Use planner configuration instead.');
}

// Check for top-level domains (excluding _legacy)
if (config.domains && !Array.isArray(config.domains)) {
  warnings.push('domains should be removed or migrated to profiles.');
} else if (Array.isArray(config.domains)) {
  errors.push(`domains array is deprecated. Use profiles + adapters instead. Found ${config.domains.length} domains.`);
}

// Check for _legacy mapping (allowed for backward compat shim)
if (config._legacy) {
  warnings.push('_legacy mapping is for backward compatibility only. Remove when migration is complete.');
}

// Check if planner_routing flag is set
if (config.features?.planner_routing === false) {
  warnings.push('features.planner_routing is set to false. Legacy routing is deprecated and will be removed.');
}

// Print results
console.log('');
if (errors.length === 0 && warnings.length === 0) {
  console.log('✅ No legacy config keys found. Configuration is clean!');
  process.exit(0);
}

if (warnings.length > 0) {
  console.log('⚠️  WARNINGS:');
  warnings.forEach(w => console.log(`   - ${w}`));
  console.log('');
}

if (errors.length > 0) {
  console.log('❌ ERRORS (migration required):');
  errors.forEach(e => console.log(`   - ${e}`));
  console.log('');
  console.log('Migration guide:');
  console.log('  1. Replace auth.policies.domains → acl.roles.{role}.allow_capabilities');
  console.log('  2. Replace domains → profiles (prompts/profiles/)');
  console.log('  3. Replace instances → adapters (with capabilities)');
  console.log('  4. Configure planner weights and thresholds');
  console.log('  5. Set features.planner_routing: true');
  console.log('');
  console.log('See docs/PROFILES.md and ARCHITECTURE.md for details.');
  process.exit(1);
}

// Warnings only - exit 0 but inform
if (warnings.length > 0) {
  console.log('✅ No critical errors, but warnings present.');
  process.exit(0);
}
