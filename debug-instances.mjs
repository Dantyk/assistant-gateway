import fs from 'fs';
const cfg = JSON.parse(fs.readFileSync('assistant.config.json', 'utf8'));
import { pickDomains } from './src/core/router/domain-router.mjs';
import { pickInstancesForDomain } from './src/core/router/instance-router.mjs';

const input = 'zobraz všetky poznámky';
console.log('Input:', input);

const domains = await pickDomains(input, cfg);
console.log('Selected domains:', domains);

for (const domainName of domains) {
  const dcfg = cfg.domains.find(x => x.name === domainName);
  const instances = await pickInstancesForDomain(dcfg, input);
  console.log(Domain '' instances:, instances);
}
