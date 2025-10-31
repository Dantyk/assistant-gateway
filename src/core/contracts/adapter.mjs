/**
 * Adapter contract enforcement
 * Ensures all adapters implement required interface
 */

/**
 * Validate adapter implements required contract
 * @param {Object} adapter - Adapter module
 * @param {string} name - Adapter name for error messages
 * @returns {boolean} True if valid
 * @throws {Error} If adapter missing required methods
 */
export function ensureAdapter(adapter, name = 'adapter') {
  const must = ['init', 'listOps', 'health', 'handle'];
  
  for (const m of must) {
    if (typeof adapter[m] !== 'function') {
      throw new Error(`Adapter ${name} missing method: ${m}()`);
    }
  }
  
  return true;
}

/**
 * Validate operation definition
 * @param {Object} op - Operation definition
 * @returns {boolean} True if valid
 */
export function ensureOperation(op) {
  if (!op.id || typeof op.id !== 'string') {
    throw new Error('Operation missing valid id');
  }
  if (!op.operation || typeof op.operation !== 'string') {
    throw new Error(`Operation ${op.id} missing operation name`);
  }
  return true;
}
