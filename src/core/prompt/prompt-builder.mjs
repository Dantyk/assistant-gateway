import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

function read(fp) { try { return fs.readFileSync(fp,'utf8'); } catch { return ''; } }
function abs(base, rel) { return path.resolve(base, rel); }

export function buildPromptForDomain(cfg, domainName, instances) {
  const root = cfg.instructions_root || process.cwd();
  const d = (cfg.domains || []).find(x => x.name === domainName);
  if (!d) throw new Error(`Domain not found: ${domainName}`);

  const domMd = d.instructions?.file ? read(abs(root, d.instructions.file)).trim() : '';
  const instMds = [];
  for (const instId of (instances || [])) {
    const pin = (cfg.plugins || []).find(p => p.id === instId);
    if (!pin) continue;
    const pInstPath = pin.path;               // ./instances/openhab/oh_home
    const cfgPath = abs(process.cwd(), pInstPath);
    
    // Read instance config to get instructions_file path
    const configPath = path.join(cfgPath, 'config.yaml');
    let instrFile = path.join(cfgPath, 'instructions.md'); // fallback
    
    try {
      const configText = fs.readFileSync(configPath, 'utf8');
      const instCfg = YAML.parse(configText);
      if (instCfg?.instructions_file) {
        instrFile = path.join(cfgPath, instCfg.instructions_file);
      }
    } catch (e) {
      // If config.yaml doesn't exist or can't be parsed, use fallback
    }
    
    const md = read(instrFile).trim();
    if (md) instMds.push(md);
  }

  const toolsLine = d.tool_prefixes?.length
    ? `\n\n**Nástroje (pref.):** ${d.tool_prefixes.map(t=>'`'+t+'`').join(', ')}`
    : '';

  return [domMd, ...instMds, toolsLine].filter(Boolean).join('\n\n').trim();
}
