/**
 * AppError - Normalized error model for assistant-gateway
 * 
 * Features:
 * - Typed error categories (auth, validation, timeout, etc.)
 * - HTTP status code mapping
 * - Retryability hints
 * - Structured details
 * - Stack trace preservation
 * 
 * @module core/errors/app-error
 */

/**
 * Base application error class
 */
export class AppError extends Error {
  /**
   * @param {string} code - Error code (e.g., 'ERR_FORBIDDEN')
   * @param {string} message - Human-readable error message
   * @param {object} [opts] - Additional options
   * @param {string} [opts.category='general'] - Error category
   * @param {number} [opts.httpStatus=500] - HTTP status code
   * @param {boolean} [opts.retryable=false] - Whether error is retryable
   * @param {object} [opts.details={}] - Additional error details
   * @param {Error} [opts.cause] - Original error (if wrapping)
   */
  constructor(code, message, opts = {}) {
    super(message);
    
    this.name = 'AppError';
    this.code = code;
    this.category = opts.category || 'general';
    this.httpStatus = opts.httpStatus || 500;
    this.retryable = opts.retryable || false;
    this.details = opts.details || {};
    this.cause = opts.cause || null;
    
    // Preserve stack trace
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
    
    // Include cause stack if present
    if (this.cause && this.cause.stack) {
      this.stack += `\n\nCaused by: ${this.cause.stack}`;
    }
  }
  
  /**
   * Convert to JSON for API responses
   * @returns {object} Serialized error
   */
  toJSON() {
    return {
      code: this.code,
      message: this.message,
      category: this.category,
      retryable: this.retryable,
      details: this.details,
      ...(process.env.NODE_ENV === 'development' && { stack: this.stack }),
    };
  }
  
  /**
   * Convert to legacy format {ok: false, error: ...}
   * @returns {object} Legacy error format
   */
  toLegacy() {
    return {
      ok: false,
      error: this.message,
      code: this.code,
      details: this.details,
    };
  }
}

/**
 * Factory methods for common error types
 */
export const Errors = {
  // ─── Authentication & Authorization ────────────────────────────────────────
  
  /**
   * Authentication required
   */
  Unauthorized(message = 'Authentication required', details = {}) {
    return new AppError('ERR_UNAUTHORIZED', message, {
      category: 'auth',
      httpStatus: 401,
      retryable: false,
      details,
    });
  },
  
  /**
   * Access forbidden
   */
  Forbidden(message = 'Access forbidden', details = {}) {
    return new AppError('ERR_FORBIDDEN', message, {
      category: 'auth',
      httpStatus: 403,
      retryable: false,
      details,
    });
  },
  
  /**
   * Policy denied
   */
  PolicyDenied(capability, reason, details = {}) {
    return new AppError('ERR_POLICY_DENIED', `Policy denied for ${capability}: ${reason}`, {
      category: 'auth',
      httpStatus: 403,
      retryable: false,
      details: { capability, reason, ...details },
    });
  },
  
  /**
   * User must confirm action (require_confirm obligation)
   */
  NeedConfirmation(capability, details = {}) {
    return new AppError('ERR_NEED_CONFIRMATION', `Action requires user confirmation: ${capability}`, {
      category: 'auth',
      httpStatus: 409, // 409 Conflict - requires confirmation to proceed
      retryable: false,
      details: { capability, need_confirm: true, ...details },
    });
  },
  
  // ─── Validation ─────────────────────────────────────────────────────────────
  
  /**
   * Invalid request
   */
  BadRequest(message = 'Invalid request', details = {}) {
    return new AppError('ERR_BAD_REQUEST', message, {
      category: 'validation',
      httpStatus: 400,
      retryable: false,
      details,
    });
  },
  
  /**
   * Missing required field
   */
  MissingField(field, details = {}) {
    return new AppError('ERR_MISSING_FIELD', `Missing required field: ${field}`, {
      category: 'validation',
      httpStatus: 400,
      retryable: false,
      details: { field, ...details },
    });
  },
  
  /**
   * Invalid field value
   */
  InvalidField(field, value, expected, details = {}) {
    return new AppError('ERR_INVALID_FIELD', `Invalid value for field "${field}": ${value}`, {
      category: 'validation',
      httpStatus: 400,
      retryable: false,
      details: { field, value, expected, ...details },
    });
  },
  
  // ─── Not Found ──────────────────────────────────────────────────────────────
  
  /**
   * Resource not found
   */
  NotFound(resource, id, details = {}) {
    return new AppError('ERR_NOT_FOUND', `${resource} not found: ${id}`, {
      category: 'not_found',
      httpStatus: 404,
      retryable: false,
      details: { resource, id, ...details },
    });
  },
  
  /**
   * Instance not found
   */
  InstanceNotFound(instanceId) {
    return new AppError('ERR_INSTANCE_NOT_FOUND', `Instance not found: ${instanceId}`, {
      category: 'not_found',
      httpStatus: 404,
      retryable: false,
      details: { instanceId },
    });
  },
  
  /**
   * Operation not allowed
   */
  OperationNotAllowed(op, instanceId, allowed = []) {
    return new AppError('ERR_OP_NOT_ALLOWED', `Operation not allowed: ${op}`, {
      category: 'validation',
      httpStatus: 400,
      retryable: false,
      details: { op, instanceId, allowed },
    });
  },
  
  /**
   * Unknown capability
   */
  UnknownCapability(message, details = {}) {
    return new AppError('ERR_UNKNOWN_CAPABILITY', message, {
      category: 'validation',
      httpStatus: 400,
      retryable: false,
      details,
    });
  },
  
  // ─── Timeout & Network ──────────────────────────────────────────────────────
  
  /**
   * Operation timeout
   */
  Timeout(message = 'Operation timeout', details = {}) {
    return new AppError('ERR_TIMEOUT', message, {
      category: 'timeout',
      httpStatus: 504,
      retryable: true,
      details,
    });
  },
  
  /**
   * Network error
   */
  NetworkError(message = 'Network error', details = {}, cause = null) {
    return new AppError('ERR_NETWORK', message, {
      category: 'network',
      httpStatus: 502,
      retryable: true,
      details,
      cause,
    });
  },
  
  /**
   * Service unavailable
   */
  ServiceUnavailable(service, details = {}) {
    return new AppError('ERR_SERVICE_UNAVAILABLE', `Service unavailable: ${service}`, {
      category: 'network',
      httpStatus: 503,
      retryable: true,
      details: { service, ...details },
    });
  },
  
  /**
   * Temporarily unavailable (circuit breaker, rate limit, etc.)
   */
  TemporaryUnavailable(instance, op, reason = 'temporarily_unavailable', details = {}) {
    return new AppError('ERR_TEMPORARY_UNAVAILABLE', `${instance}.${op} temporarily unavailable: ${reason}`, {
      category: 'network',
      httpStatus: 503,
      retryable: true,
      details: { instance, op, reason, ...details },
    });
  },
  
  // ─── External API ───────────────────────────────────────────────────────────
  
  /**
   * External API error
   */
  ExternalAPIError(api, statusCode, message, details = {}) {
    return new AppError('ERR_EXTERNAL_API', `${api} error: ${message}`, {
      category: 'external',
      httpStatus: 502,
      retryable: statusCode >= 500,
      details: { api, statusCode, ...details },
    });
  },
  
  /**
   * OpenAI API error
   */
  OpenAIError(message, details = {}, cause = null) {
    return new AppError('ERR_OPENAI', `OpenAI error: ${message}`, {
      category: 'external',
      httpStatus: 502,
      retryable: true,
      details,
      cause,
    });
  },
  
  // ─── Configuration ──────────────────────────────────────────────────────────
  
  /**
   * Configuration error
   */
  ConfigError(message, details = {}) {
    return new AppError('ERR_CONFIG', message, {
      category: 'config',
      httpStatus: 500,
      retryable: false,
      details,
    });
  },
  
  /**
   * Adapter error
   */
  AdapterError(instanceId, op, message, details = {}, cause = null) {
    return new AppError('ERR_ADAPTER', `Adapter error (${instanceId}.${op}): ${message}`, {
      category: 'adapter',
      httpStatus: 500,
      retryable: false,
      details: { instanceId, op, ...details },
      cause,
    });
  },
  
  // ─── Rate Limiting ──────────────────────────────────────────────────────────
  
  /**
   * Rate limit exceeded
   */
  RateLimitExceeded(actor, retryAfter = null, details = {}) {
    return new AppError('ERR_RATE_LIMIT', 'Rate limit exceeded', {
      category: 'rate_limit',
      httpStatus: 429,
      retryable: true,
      details: { actor, retryAfter, ...details },
    });
  },
  
  // ─── Internal ───────────────────────────────────────────────────────────────
  
  /**
   * Internal server error
   */
  Internal(message = 'Internal server error', details = {}, cause = null) {
    return new AppError('ERR_INTERNAL', message, {
      category: 'internal',
      httpStatus: 500,
      retryable: false,
      details,
      cause,
    });
  },
  
  /**
   * Not implemented
   */
  NotImplemented(feature, details = {}) {
    return new AppError('ERR_NOT_IMPLEMENTED', `Not implemented: ${feature}`, {
      category: 'internal',
      httpStatus: 501,
      retryable: false,
      details: { feature, ...details },
    });
  },
};

/**
 * Wrap an unknown error into AppError
 * @param {Error|string|any} err - Error to wrap
 * @param {string} [defaultMessage] - Default message if err is not Error
 * @returns {AppError}
 */
export function wrapError(err, defaultMessage = 'Unknown error') {
  if (err instanceof AppError) {
    return err;
  }
  
  if (err instanceof Error) {
    return new AppError('ERR_INTERNAL', err.message || defaultMessage, {
      category: 'internal',
      httpStatus: 500,
      retryable: false,
      cause: err,
    });
  }
  
  return new AppError('ERR_INTERNAL', String(err) || defaultMessage, {
    category: 'internal',
    httpStatus: 500,
    retryable: false,
  });
}

/**
 * Check if error is retryable
 * @param {Error|AppError} err - Error to check
 * @returns {boolean}
 */
export function isRetryable(err) {
  if (err instanceof AppError) {
    return err.retryable;
  }
  
  // Default heuristics for non-AppError
  const message = String(err?.message || err).toLowerCase();
  return (
    message.includes('timeout') ||
    message.includes('econnrefused') ||
    message.includes('enotfound') ||
    message.includes('etimedout') ||
    message.includes('503') ||
    message.includes('502')
  );
}
