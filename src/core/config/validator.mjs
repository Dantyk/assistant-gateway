// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import Ajv from 'ajv';

// Load all schemas at module level
const ajv = new Ajv({ allErrors: true, strict: false });
const base = path.resolve(process.cwd(), 'config/schema');
/** @param {string} name */
const load = (name) => JSON.parse(fs.readFileSync(path.join(base, name), 'utf8'));

// Load referenced schemas (capability must be loaded first as it's referenced by adapter)
ajv.addSchema(load('capability.schema.json'));
ajv.addSchema(load('adapter.schema.json'));
ajv.addSchema(load('profile.schema.json'));

const assistantSchema = load('assistant.schema.json');
const securitySchema = load('security.schema.json');
const runtimeSchema = load('runtime.schema.json');

/**
 * Validate assistant configuration
 * @param {object} cfg - Assistant configuration
 * @returns {{valid: boolean, errors: any[]}} Validation result
 */
export function validateAssistantConfig(cfg) {
  const validate = ajv.compile(assistantSchema);
  const valid = validate(cfg);
  return { valid, errors: validate.errors || [] };
}

/**
 * Validate security configuration
 * @param {object} cfg - Security configuration
 * @returns {{valid: boolean, errors: any[]}} Validation result
 */
export function validateSecurityConfig(cfg) {
  const validate = ajv.compile(securitySchema);
  const valid = validate(cfg);
  return { valid, errors: validate.errors || [] };
}

/**
 * Validate runtime configuration
 * @param {object} cfg - Runtime configuration
 * @returns {{valid: boolean, errors: any[]}} Validation result
 */
export function validateRuntimeConfig(cfg) {
  const validate = ajv.compile(runtimeSchema);
  const valid = validate(cfg);
  return { valid, errors: validate.errors || [] };
}

/**
 * Validate all configurations (fail-fast on first error)
 * @param {{assistant: object, security?: object, runtime?: object}} configs - All configuration objects
 * @returns {{valid: boolean, errors: any[], source?: string}} Validation result with source file identification
 */
export function validateAllConfigs({ assistant, security, runtime }) {
  // Validate assistant (required)
  const assistantResult = validateAssistantConfig(assistant);
  if (!assistantResult.valid) {
    return { valid: false, errors: assistantResult.errors, source: 'assistant.yaml' };
  }
  
  // Validate security (optional)
  if (security) {
    const securityResult = validateSecurityConfig(security);
    if (!securityResult.valid) {
      return { valid: false, errors: securityResult.errors, source: 'security.yaml' };
    }
  }
  
  // Validate runtime (optional)
  if (runtime) {
    const runtimeResult = validateRuntimeConfig(runtime);
    if (!runtimeResult.valid) {
      return { valid: false, errors: runtimeResult.errors, source: 'runtime.yaml' };
    }
  }
  
  return { valid: true, errors: [] };
}
