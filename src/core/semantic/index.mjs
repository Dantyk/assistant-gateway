import { pickDomains } from '../router/domain-router.mjs';
import { pickInstancesForDomain } from '../router/instance-router.mjs';

/**
 * Simple semantic query function for CLI usage
 */
export async function semanticQuery(cfg, query) {
  try {
    let domains = await pickDomains(query, cfg);
    
    // If router returns null (AI should decide), use first enabled domain as fallback for CLI
    if (domains === null) {
      const validDomains = (cfg.domains || []).filter(d => d.enabled);
      if (validDomains.length > 0) {
        domains = [validDomains[0].name];
      } else {
        throw new Error('No enabled domains available');
      }
    }
    
    // Ensure domains is an array
    if (!Array.isArray(domains)) {
      domains = [domains].filter(Boolean);
    }
    
    const results = [];

    for (const domainName of domains) {
      const dcfg = (cfg.domains || []).find(x => x.name === domainName);
      if (!dcfg || dcfg.enabled === false) continue;

      let instances = await pickInstancesForDomain(dcfg, cfg, query);
      
      // If instance router returns null, use all instances as fallback
      if (instances === null) {
        instances = dcfg.instances || [];
      }
      
      results.push({
        domain: domainName,
        instances: instances,
        semantic_config: dcfg.router?.semantic
      });
    }

    return {
      query,
      domains: results,
      timestamp: new Date().toISOString()
    };
  } catch (error) {
    return {
      query,
      error: error.message,
      timestamp: new Date().toISOString()
    };
  }
}