/**
 * Simple LRU Cache with TTL for profile resolution
 * 
 * Caches profile resolution results to avoid repeated DB/notes lookups.
 * Each entry expires after TTL milliseconds.
 * 
 * Usage:
 *   const cache = new ProfileCache({ maxSize: 100, ttl: 15000 });
 *   
 *   const cached = cache.get('user123');
 *   if (cached) return cached;
 *   
 *   const profile = await fetchProfile('user123');
 *   cache.set('user123', profile);
 */

export class ProfileCache {
  /**
   * @param {object} options
   * @param {number} options.maxSize - Maximum cache entries (default: 100)
   * @param {number} options.ttl - Time-to-live in milliseconds (default: 15000)
   */
  constructor({ maxSize = 100, ttl = 15000 } = {}) {
    this.maxSize = maxSize;
    this.ttl = ttl;
    
    // Map<key, { value: any, timestamp: number }>
    this.cache = new Map();
  }

  /**
   * Get value from cache
   * @param {string} key
   * @returns {any|null} Cached value or null if not found/expired
   */
  get(key) {
    const entry = this.cache.get(key);
    if (!entry) return null;
    
    // Check TTL
    const now = Date.now();
    if (now - entry.timestamp > this.ttl) {
      this.cache.delete(key);
      return null;
    }
    
    // Move to end (LRU: most recently used)
    this.cache.delete(key);
    this.cache.set(key, entry);
    
    return entry.value;
  }

  /**
   * Set value in cache
   * @param {string} key
   * @param {any} value
   */
  set(key, value) {
    // Remove existing entry (to update position)
    if (this.cache.has(key)) {
      this.cache.delete(key);
    }
    
    // Evict oldest entry if at capacity
    if (this.cache.size >= this.maxSize) {
      const firstKey = this.cache.keys().next().value;
      this.cache.delete(firstKey);
    }
    
    // Add new entry
    this.cache.set(key, {
      value,
      timestamp: Date.now()
    });
  }

  /**
   * Check if key exists and is not expired
   * @param {string} key
   * @returns {boolean}
   */
  has(key) {
    return this.get(key) !== null;
  }

  /**
   * Delete entry
   * @param {string} key
   * @returns {boolean} True if entry was deleted
   */
  delete(key) {
    return this.cache.delete(key);
  }

  /**
   * Clear all entries
   */
  clear() {
    this.cache.clear();
  }

  /**
   * Evict expired entries (manual cleanup)
   * @returns {number} Number of entries evicted
   */
  evictExpired() {
    const now = Date.now();
    let evicted = 0;
    
    for (const [key, entry] of this.cache.entries()) {
      if (now - entry.timestamp > this.ttl) {
        this.cache.delete(key);
        evicted++;
      }
    }
    
    return evicted;
  }

  /**
   * Get cache stats
   * @returns {object} { size, maxSize, ttl, hitRate }
   */
  getStats() {
    return {
      size: this.cache.size,
      maxSize: this.maxSize,
      ttl: this.ttl,
      entries: Array.from(this.cache.keys())
    };
  }
}
