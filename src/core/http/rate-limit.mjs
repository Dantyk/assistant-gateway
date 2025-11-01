/**
 * Token Bucket Rate Limiter
 * 
 * Implements per-actor rate limiting using token bucket algorithm.
 * Each actor gets a bucket with a max capacity and refill rate.
 * 
 * Usage:
 *   const limiter = new RateLimiter({ capacity: 10, refillRate: 1, refillInterval: 1000 });
 *   if (limiter.tryConsume(actorId, 1)) {
 *     // Allow request
 *   } else {
 *     // Rate limit exceeded
 *   }
 */

export class RateLimiter {
  /**
   * @param {object} options
   * @param {number} options.capacity - Max tokens per bucket (default: 10)
   * @param {number} options.refillRate - Tokens added per refill (default: 1)
   * @param {number} options.refillInterval - Refill interval in ms (default: 1000)
   */
  constructor({ capacity = 10, refillRate = 1, refillInterval = 1000 } = {}) {
    this.capacity = capacity;
    this.refillRate = refillRate;
    this.refillInterval = refillInterval;
    
    // Actor buckets: Map<actorId, { tokens: number, lastRefill: timestamp }>
    this.buckets = new Map();
  }

  /**
   * Try to consume tokens from actor's bucket
   * @param {string} actorId - Unique actor identifier
   * @param {number} tokens - Number of tokens to consume (default: 1)
   * @returns {boolean} True if tokens consumed successfully, false if rate limit exceeded
   */
  tryConsume(actorId, tokens = 1) {
    const now = Date.now();
    
    // Get or create bucket for this actor
    let bucket = this.buckets.get(actorId);
    if (!bucket) {
      bucket = {
        tokens: this.capacity,
        lastRefill: now
      };
      this.buckets.set(actorId, bucket);
    }
    
    // Refill tokens based on elapsed time
    const elapsed = now - bucket.lastRefill;
    const refills = Math.floor(elapsed / this.refillInterval);
    if (refills > 0) {
      bucket.tokens = Math.min(this.capacity, bucket.tokens + (refills * this.refillRate));
      bucket.lastRefill = now;
    }
    
    // Try to consume tokens
    if (bucket.tokens >= tokens) {
      bucket.tokens -= tokens;
      return true;
    }
    
    return false;
  }

  /**
   * Get current token count for an actor
   * @param {string} actorId
   * @returns {number} Current token count (0 if actor not found)
   */
  getTokenCount(actorId) {
    const bucket = this.buckets.get(actorId);
    if (!bucket) return this.capacity; // New actor has full capacity
    
    // Calculate current tokens with refills
    const now = Date.now();
    const elapsed = now - bucket.lastRefill;
    const refills = Math.floor(elapsed / this.refillInterval);
    return Math.min(this.capacity, bucket.tokens + (refills * this.refillRate));
  }

  /**
   * Reset rate limit for an actor (e.g., after auth change)
   * @param {string} actorId
   */
  reset(actorId) {
    this.buckets.delete(actorId);
  }

  /**
   * Clear all buckets (e.g., on config reload)
   */
  clear() {
    this.buckets.clear();
  }

  /**
   * Get stats for monitoring
   * @returns {object} { actorCount, buckets: Array<{actorId, tokens}> }
   */
  getStats() {
    const buckets = Array.from(this.buckets.entries()).map(([actorId, bucket]) => ({
      actorId,
      tokens: this.getTokenCount(actorId),
      capacity: this.capacity
    }));
    
    return {
      actorCount: this.buckets.size,
      buckets
    };
  }
}

/**
 * Express middleware factory for rate limiting with per-role support
 * @param {RateLimiter} limiter - Default rate limiter instance
 * @param {function} getActorId - Function to extract actor ID from request (req => string)
 * @param {Object} roleLimiters - Map of role name to RateLimiter (optional)
 * @param {function} getRole - Function to extract role from request (req => string) (optional)
 * @returns {function} Express middleware
 */
export function rateLimitMiddleware(limiter, getActorId, roleLimiters = {}, getRole = null) {
  return (req, res, next) => {
    const actorId = getActorId(req);
    
    // Determine which limiter to use based on role
    let activeLimiter = limiter;
    let role = null;
    
    if (getRole && Object.keys(roleLimiters).length > 0) {
      role = getRole(req);
      if (role && roleLimiters[role]) {
        activeLimiter = roleLimiters[role];
      }
    }
    
    if (!actorId) {
      // No actor ID (e.g., unauthenticated) - use IP as fallback
      const ip = req.ip || req.connection.remoteAddress || 'unknown';
      if (!activeLimiter.tryConsume(ip, 1)) {
        return res.status(429).json({
          ok: false,
          error: 'Rate limit exceeded. Skús to znova o chvíľu.',
          httpStatus: 429,
          retryAfter: Math.ceil(activeLimiter.refillInterval / 1000) // seconds
        });
      }
    } else {
      // Authenticated actor
      if (!activeLimiter.tryConsume(actorId, 1)) {
        const tokensRemaining = activeLimiter.getTokenCount(actorId);
        return res.status(429).json({
          ok: false,
          error: `Rate limit exceeded pre ${actorId}${role ? ` (${role})` : ''}. Počkaj ${Math.ceil(activeLimiter.refillInterval / 1000)}s.`,
          httpStatus: 429,
          tokensRemaining,
          retryAfter: Math.ceil(activeLimiter.refillInterval / 1000)
        });
      }
    }
    
    next();
  };
}
