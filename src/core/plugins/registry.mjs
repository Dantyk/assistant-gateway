// src/core/plugins/registry.mjs

/**
 * Global plugin registry storage
 * Thread-safe singleton pattern for plugin capability lookups
 */

let globalRegistry = null;

/**
 * Set the global plugin registry
 * @param {Object} registry - Registry object with byName and byCapability Maps
 * @param {Map} registry.byName - Map of plugin name → plugin metadata
 * @param {Map} registry.byCapability - Map of capability name → capability metadata
 */
export function setRegistry(registry) {
  if (!registry || !registry.byName || !registry.byCapability) {
    throw new Error('Invalid registry: must have byName and byCapability properties');
  }
  globalRegistry = registry;
  console.log(`[plugin-registry] Registered ${registry.byName.size} plugins with ${registry.byCapability.size} capabilities`);
}

/**
 * Get the global plugin registry
 * @returns {Object|null} Registry object or null if not initialized
 */
export function getRegistry() {
  return globalRegistry;
}

/**
 * Look up a capability by name
 * @param {string} capabilityName - Capability name (format: plugin.operation)
 * @returns {Object|null} Capability metadata or null if not found
 * @returns {string} .plugin - Plugin name providing this capability
 * @returns {string} .version - Plugin version
 * @returns {Object} .capability - Capability definition from manifest
 */
export function getCapability(capabilityName) {
  if (!globalRegistry) {
    throw new Error('Plugin registry not initialized. Call setRegistry() first.');
  }
  
  return globalRegistry.byCapability.get(capabilityName) || null;
}

/**
 * Get plugin metadata by name
 * @param {string} pluginName - Plugin name
 * @returns {Object|null} Plugin metadata or null if not found
 */
export function getPlugin(pluginName) {
  if (!globalRegistry) {
    throw new Error('Plugin registry not initialized. Call setRegistry() first.');
  }
  
  return globalRegistry.byName.get(pluginName) || null;
}

/**
 * List all registered capabilities
 * @returns {Array<string>} Array of capability names
 */
export function listCapabilities() {
  if (!globalRegistry) {
    return [];
  }
  
  return Array.from(globalRegistry.byCapability.keys());
}

/**
 * List all registered plugins
 * @returns {Array<Object>} Array of plugin summaries
 */
export function listPlugins() {
  if (!globalRegistry) {
    return [];
  }
  
  return Array.from(globalRegistry.byName.entries()).map(([name, meta]) => ({
    name,
    version: meta.manifest.version,
    riskLevel: meta.manifest.riskLevel,
    capabilities: meta.manifest.capabilities.length,
    source: meta.source
  }));
}
