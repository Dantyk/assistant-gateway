import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

function read(fp) { try { return fs.readFileSync(fp,'utf8'); } catch { return ''; } }
function abs(base, rel) { return path.resolve(base, rel); }

/**
 * Build prompt from profileStack (capability-based routing).
 * Loads and concatenates prompt fragments in order: primary → global.
 * 
 * @param {object} cfg - Global config
 * @param {object|Array} profileStack - Either {primary, global} or ['smarthome', 'global']
 * @param {Array} [instances] - Instance IDs to include (optional)
 * @returns {string} Concatenated prompt
 */
export function buildPromptFromProfileStack(cfg, profileStack, instances = []) {
  const profiles = Array.isArray(profileStack) 
    ? profileStack 
    : [profileStack?.primary, profileStack?.global].filter(Boolean);
  
  const fragments = [];
  const root = process.cwd();
  
  // Load profile prompts (primary → global)
  for (const profileName of profiles) {
    if (!profileName) continue;
    
    // Try new profile path first
    const profilePath = abs(root, `prompts/profiles/${profileName}.md`);
    let content = read(profilePath).trim();
    
    // Fallback to legacy domain path
    if (!content) {
      const legacyPath = abs(root, `prompts/domains/${profileName}.md`);
      content = read(legacyPath).trim();
      if (content) {
        console.warn(`[prompt-builder] Using legacy domain prompt: ${legacyPath} (migrate to prompts/profiles/)`);
      }
    }
    
    if (content) fragments.push(content);
  }
  
  // Load instance prompts
  for (const instId of instances) {
    const instrFile = abs(root, `prompts/instances/${instId}.md`);
    const md = read(instrFile).trim();
    if (md) fragments.push(md);
  }
  
  return fragments.join('\n\n').trim();
}

/**
 * Build prompt from planResult (uses profileStack from Planner).
 * 
 * @param {object} planResult - Result from plan() function
 * @param {object} cfg - Global config
 * @returns {string} Final prompt string
 */
export function getPromptForPlan(planResult, cfg) {
  const { profileStack, selectedAdapterId } = planResult;
  const instances = selectedAdapterId ? [selectedAdapterId] : [];
  
  return buildPromptFromProfileStack(cfg, profileStack, instances);
}

/**
 * Build prompt for domain (DEPRECATED - use buildPromptFromProfileStack).
 * Kept for backward compatibility.
 * 
 * @deprecated Use buildPromptFromProfileStack with profile names instead
 */
export function buildPromptForDomain(cfg, domainName, instances) {
  const root = cfg.instructions_root || process.cwd();
  const d = (cfg.domains || []).find(x => x.name === domainName);
  if (!d) throw new Error(`Domain not found: ${domainName}`);

  console.warn(`[prompt-builder] buildPromptForDomain is deprecated. Use buildPromptFromProfileStack instead.`);

  const domMd = d.instructions?.file ? read(abs(root, d.instructions.file)).trim() : '';
  const instMds = [];
  for (const instId of (instances || [])) {
    const pin = (cfg.instances || []).find(p => p.id === instId);
    if (!pin) continue;
    
    const instrFile = abs(process.cwd(), `prompts/instances/${instId}.md`);
    const md = read(instrFile).trim();
    if (md) instMds.push(md);
  }

  const toolsLine = d.tool_prefixes?.length
    ? `\n\n**Nástroje (pref.):** ${d.tool_prefixes.map(t=>'`'+t+'`').join(', ')}`
    : '';

  return [domMd, ...instMds, toolsLine].filter(Boolean).join('\n\n').trim();
}
