// plugins-local/openwrt/index.mjs
/**
 * openwrt Plugin
 * 
 * TODO: Add plugin description
 */

/**
 * Plugin factory function
 * Called once during plugin loading
 * 
 * @returns {Object} Adapter instance with ops
 */
export function createAdapter() {
  return {
    /**
     * Initialize plugin (optional hook)
     * @param {string} instanceId - Instance identifier
     * @param {Object} config - Instance configuration
     */
    async init(instanceId, config) {
      console.log(`[openwrt] Initialized for instance: ${instanceId}`);
    },
    
    /**
     * Operations exposed by this plugin
     */
    ops: {
      /**
       * Example operation - replace with your own
       * @param {Object} args - Operation arguments
       * @param {string} args.input - Example input
       * @returns {Object} Result
       */
      example({ input }) {
        if (!input || typeof input !== 'string') {
          throw new Error('Missing or invalid "input" parameter');
        }
        
        // TODO: Implement your logic here
        return {
          result: `Processed: ${input}`
        };
      }
    }
  };
}
