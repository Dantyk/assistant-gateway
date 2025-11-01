// plugins-local/echo/index.mjs
/**
 * Echo Plugin - Example minimal plugin for assistant-gateway
 * 
 * Demonstrates:
 * - plugin.manifest.json structure
 * - createAdapter() factory pattern
 * - Capability naming (plugin.operation)
 * - Input/output schemas
 * - Risk level: low (read-only operations)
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
      console.log(`[echo] Initialized for instance: ${instanceId}`);
    },
    
    /**
     * Operations exposed by this plugin
     */
    ops: {
      /**
       * Echo back the provided text
       * @param {Object} args - Operation arguments
       * @param {string} args.text - Text to echo
       * @returns {Object} Echo response
       */
      say({ text }) {
        if (!text || typeof text !== 'string') {
          throw new Error('Missing or invalid "text" parameter');
        }
        
        return {
          text,
          timestamp: new Date().toISOString()
        };
      },
      
      /**
       * Reverse the provided text
       * @param {Object} args - Operation arguments
       * @param {string} args.text - Text to reverse
       * @returns {Object} Reversed text
       */
      reverse({ text }) {
        if (!text || typeof text !== 'string') {
          throw new Error('Missing or invalid "text" parameter');
        }
        
        return {
          reversed: text.split('').reverse().join('')
        };
      }
    }
  };
}
