import { validateSecurityConfig } from '../src/core/config/validator.mjs';
import YAML from 'yaml';
import fs from 'fs';

const securityYaml = fs.readFileSync('./config/security.yaml', 'utf8');
const cfg = YAML.parse(securityYaml);

console.log('Testing security.yaml validation...\n');
console.log('First policy:', JSON.stringify(cfg.policies[0], null, 2));

const result = validateSecurityConfig(cfg);
console.log('\nValidation result:', JSON.stringify(result, null, 2));

if (!result.valid) {
  process.exit(1);
}
console.log('\n✅ Validation passed!');
