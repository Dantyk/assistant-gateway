import { pickDomains } from '../router/domain-router.mjs';
import { pickInstancesForDomain } from '../router/instance-router.mjs';

/**
 * Simple semantic query function for CLI usage
 */
export async function semanticQuery(cfg, query) {
  try {
    const domains = await pickDomains(query, cfg);
    const results = [];

    for (const domainName of domains) {
      const dcfg = (cfg.domains || []).find(x => x.name === domainName);
      if (!dcfg || dcfg.enabled === false) continue;

      const instances = await pickInstancesForDomain(dcfg, query);
      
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