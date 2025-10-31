/**
 * Structured logging utility
 * 
 * Supports LOG_LEVEL environment variable:
 * - debug: All messages
 * - info: Info, warn, error (default)
 * - warn: Warn and error only
 * - error: Errors only
 * 
 * Supports LOG_FORMAT environment variable:
 * - json: Structured JSON output (for production)
 * - text: Human-readable text (default, for development)
 * 
 * Usage:
 *   import { logger } from './core/telemetry/logger.mjs';
 *   
 *   logger.info('Server started', { port: 7777, model: 'gpt-4' });
 *   logger.error('Request failed', { error: err.message, userId: 'user123' });
 */

const LOG_LEVELS = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3
};

const currentLevel = LOG_LEVELS[process.env.LOG_LEVEL?.toLowerCase()] ?? LOG_LEVELS.info;
const format = process.env.LOG_FORMAT?.toLowerCase() === 'json' ? 'json' : 'text';

/**
 * Log a message with given level
 * @param {string} level - Log level (debug|info|warn|error)
 * @param {string} message - Log message
 * @param {object} meta - Additional metadata (if contains correlationId, it's preserved)
 */
function log(level, message, meta = {}) {
  const levelNum = LOG_LEVELS[level] ?? LOG_LEVELS.info;
  
  // Filter by level
  if (levelNum < currentLevel) return;
  
  const timestamp = new Date().toISOString();
  
  // Include correlationId if present in meta
  const logMeta = { ...meta };
  if (meta.correlationId) {
    logMeta.correlationId = meta.correlationId;
  }
  
  if (format === 'json') {
    // Structured JSON logging
    const logEntry = {
      timestamp,
      level,
      message,
      ...logMeta
    };
    console.log(JSON.stringify(logEntry));
  } else {
    // Human-readable text
    const metaStr = Object.keys(logMeta).length > 0 
      ? ' ' + JSON.stringify(logMeta) 
      : '';
    const prefix = {
      debug: '🐛',
      info: 'ℹ️ ',
      warn: '⚠️ ',
      error: '❌'
    }[level] || '';
    
    console.log(`[${timestamp}] ${prefix} ${level.toUpperCase()}: ${message}${metaStr}`);
  }
}

export const logger = {
  debug: (message, meta) => log('debug', message, meta),
  info: (message, meta) => log('info', message, meta),
  warn: (message, meta) => log('warn', message, meta),
  error: (message, meta) => log('error', message, meta),
  
  // Get current configuration
  getConfig: () => ({
    level: Object.keys(LOG_LEVELS).find(k => LOG_LEVELS[k] === currentLevel),
    format
  })
};
