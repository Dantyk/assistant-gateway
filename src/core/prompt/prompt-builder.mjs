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
  // Extract profile IDs (handle both object and array formats)
  let profileIds = [];
  
  if (Array.isArray(profileStack)) {
    // Legacy array format: ['smarthome', 'global']
    profileIds = profileStack;
  } else if (profileStack && typeof profileStack === 'object') {
    // New object format: {primary: {id, ...}, global: {id, ...}}
    const primary = profileStack.primary;
    const global = profileStack.global;
    
    // Extract ID strings from profile objects
    if (primary && primary.id) {
      profileIds.push(primary.id);
    }
    if (global && global.id && global.id !== primary?.id) {
      // Add global only if different from primary
      profileIds.push(global.id);
    }
  }
  
  const fragments = [];
  const root = process.cwd();
  
  // Load profile prompts (primary → global)
  for (const profileId of profileIds) {
    if (!profileId || typeof profileId !== 'string') {
      console.warn(`[prompt-builder] Skipping invalid profile ID:`, profileId);
      continue;
    }
    
    // Load from prompts/profiles/ (single source of truth)
    const profilePath = abs(root, `prompts/profiles/${profileId}.md`);
    const content = read(profilePath).trim();
    
    if (content) {
      fragments.push(content);
    } else {
      console.warn(`[prompt-builder] Profile prompt not found: ${profilePath}`);
      console.warn(`[prompt-builder] Legacy prompts/domains/ folder has been removed. Use prompts/profiles/ instead.`);
    }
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
