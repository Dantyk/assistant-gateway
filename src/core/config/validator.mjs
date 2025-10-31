import fs from 'node:fs';
import path from 'node:path';
import Ajv from 'ajv';

export function validateAssistantConfig(cfg) {
  const ajv = new Ajv({ allErrors: true, strict: false });
  const base = path.resolve(process.cwd(), 'config/schema');
  const load = (name) => JSON.parse(fs.readFileSync(path.join(base, name), 'utf8'));
  // load referenced schemas (capability must be loaded first as it's referenced by adapter)
  ajv.addSchema(load('capability.schema.json'));
  ajv.addSchema(load('adapter.schema.json'));
  ajv.addSchema(load('profile.schema.json'));
  const assistant = load('assistant.schema.json');
  const validate = ajv.compile(assistant);
  const ok = validate(cfg);
  return { ok, errors: validate.errors || [] };
}
