/**
 * Error Middleware - Centralized error handler for Express
 * 
 * Features:
 * - Catch all errors (sync and async)
 * - Convert to normalized AppError format
 * - Log errors with correlation ID
 * - Return structured JSON responses
 * - Hide stack traces in production
 * 
 * @module core/errors/middleware
 */

import { AppError, wrapError } from './app-error.mjs';
import { logger } from '../telemetry/logger.mjs';
import { redact } from '../telemetry/redact.mjs';

/**
 * Express error handler middleware
 * 
 * Usage:
 *   import { errorHandler } from './core/errors/middleware.mjs';
 *   app.use(errorHandler);
 * 
 * @param {Error} err - Error object
 * @param {object} req - Express request
 * @param {object} res - Express response
 * @param {Function} next - Express next function
 */
export function errorHandler(err, req, res, next) {
  // Skip if response already sent
  if (res.headersSent) {
    return next(err);
  }
  
  // Wrap into AppError if needed
  const appError = err instanceof AppError ? err : wrapError(err);
  
  // Extract correlation ID from request
  const correlationId = req.correlationId || 'unknown';
  
  // Log error
  const logMeta = {
    correlationId,
    code: appError.code,
    category: appError.category,
    httpStatus: appError.httpStatus,
    retryable: appError.retryable,
    path: req.path,
    method: req.method,
    ip: req.ip,
    actor: req.actor || 'unknown',
  };
  
  // Redact sensitive data from error message
  const redactedMessage = redact(appError.message);
  
  if (appError.httpStatus >= 500) {
    logger.error(`Error: ${redactedMessage}`, {
      ...logMeta,
      details: appError.details,
      stack: appError.stack,
    });
  } else if (appError.httpStatus >= 400) {
    logger.warn(`Client error: ${redactedMessage}`, logMeta);
  } else {
    logger.info(`Error (non-error status): ${redactedMessage}`, logMeta);
  }
  
  // Build response
  const response = {
    ok: false,
    error: {
      code: appError.code,
      message: redactedMessage,
      category: appError.category,
      retryable: appError.retryable,
      details: appError.details,
      correlationId,
    },
  };
  
  // Include stack trace in development
  if (process.env.NODE_ENV === 'development' && appError.stack) {
    response.error.stack = appError.stack;
  }
  
  // Send response
  res.status(appError.httpStatus).json(response);
}

/**
 * Async handler wrapper - catches async errors and passes to Express error handler
 * 
 * Usage:
 *   import { asyncHandler } from './core/errors/middleware.mjs';
 *   
 *   app.get('/api/data', asyncHandler(async (req, res) => {
 *     const data = await fetchData();
 *     res.json({ ok: true, data });
 *   }));
 * 
 * @param {Function} fn - Async route handler
 * @returns {Function} Wrapped handler
 */
export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/**
 * 404 handler - handles routes that don't exist
 * 
 * Usage:
 *   import { notFoundHandler } from './core/errors/middleware.mjs';
 *   
 *   // Mount after all routes
 *   app.use(notFoundHandler);
 *   app.use(errorHandler);
 * 
 * @param {object} req - Express request
 * @param {object} res - Express response
 * @param {Function} next - Express next function
 */
export function notFoundHandler(req, res, next) {
  const err = new AppError('ERR_NOT_FOUND', `Route not found: ${req.method} ${req.path}`, {
    category: 'not_found',
    httpStatus: 404,
    retryable: false,
    details: {
      method: req.method,
      path: req.path,
    },
  });
  
  next(err);
}

/**
 * Validation error helper - throws AppError for validation failures
 * 
 * Usage:
 *   import { validateField } from './core/errors/middleware.mjs';
 *   
 *   validateField(req.body.email, 'email', 'email address');
 *   validateField(req.body.age, 'age', 'number >= 0', val => typeof val === 'number' && val >= 0);
 * 
 * @param {any} value - Value to validate
 * @param {string} field - Field name
 * @param {string} [expected] - Expected type/format description
 * @param {Function} [validator] - Optional validator function
 * @throws {AppError} If validation fails
 */
export function validateField(value, field, expected = 'non-empty value', validator = null) {
  // Check if value is present
  if (value === null || value === undefined || value === '') {
    throw new AppError('ERR_MISSING_FIELD', `Missing required field: ${field}`, {
      category: 'validation',
      httpStatus: 400,
      retryable: false,
      details: { field, expected },
    });
  }
  
  // Run custom validator if provided
  if (validator && !validator(value)) {
    throw new AppError('ERR_INVALID_FIELD', `Invalid value for field "${field}"`, {
      category: 'validation',
      httpStatus: 400,
      retryable: false,
      details: { field, value: String(value), expected },
    });
  }
}

/**
 * Batch validation helper
 * 
 * Usage:
 *   import { validateFields } from './core/errors/middleware.mjs';
 *   
 *   validateFields(req.body, {
 *     email: { type: 'string', required: true },
 *     age: { type: 'number', required: true, validator: val => val >= 0 },
 *     name: { type: 'string', required: false },
 *   });
 * 
 * @param {object} data - Object containing fields
 * @param {object} rules - Validation rules { field: { type, required, validator } }
 * @throws {AppError} If validation fails
 */
export function validateFields(data, rules) {
  for (const [field, rule] of Object.entries(rules)) {
    const value = data[field];
    
    // Check required
    if (rule.required && (value === null || value === undefined || value === '')) {
      throw new AppError('ERR_MISSING_FIELD', `Missing required field: ${field}`, {
        category: 'validation',
        httpStatus: 400,
        retryable: false,
        details: { field, expected: rule.type },
      });
    }
    
    // Skip validation if not required and not present
    if (!rule.required && (value === null || value === undefined || value === '')) {
      continue;
    }
    
    // Check type
    if (rule.type && typeof value !== rule.type) {
      throw new AppError('ERR_INVALID_FIELD', `Invalid type for field "${field}"`, {
        category: 'validation',
        httpStatus: 400,
        retryable: false,
        details: { field, expected: rule.type, actual: typeof value },
      });
    }
    
    // Run custom validator
    if (rule.validator && !rule.validator(value)) {
      throw new AppError('ERR_INVALID_FIELD', `Invalid value for field "${field}"`, {
        category: 'validation',
        httpStatus: 400,
        retryable: false,
        details: { field, value: String(value) },
      });
    }
  }
}
