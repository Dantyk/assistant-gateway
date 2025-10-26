// src/core/telemetry/redact.mjs
// PII redaction utility for safe logging

/**
 * Redact sensitive information from logs
 * Scrubs: passwords, tokens, IPs, emails, phone numbers
 * 
 * @param {string|object} input - String or object to redact
 * @returns {string|object} Redacted copy
 */
export function redact(input) {
  if (input === null || input === undefined) {
    return input;
  }

  // Handle objects recursively
  if (typeof input === 'object') {
    if (Array.isArray(input)) {
      return input.map(item => redact(item));
    }
    
    const redacted = {};
    for (const [key, value] of Object.entries(input)) {
      // Redact entire field if key suggests sensitive data
      if (isSensitiveKey(key)) {
        redacted[key] = '[REDACTED]';
      } else {
        redacted[key] = redact(value);
      }
    }
    return redacted;
  }

  // Handle strings
  if (typeof input === 'string') {
    return redactString(input);
  }

  // Return primitives as-is
  return input;
}

/**
 * Check if key name suggests sensitive data
 */
function isSensitiveKey(key) {
  const lowerKey = key.toLowerCase();
  const sensitivePatterns = [
    'password', 'passwd', 'pwd',
    'token', 'secret', 'apikey', 'api_key',
    'authorization', 'auth',
    'cookie', 'session',
    'credit_card', 'creditcard', 'cvv',
    'ssn', 'social_security'
  ];
  
  return sensitivePatterns.some(pattern => lowerKey.includes(pattern));
}

/**
 * Redact sensitive patterns from strings
 */
function redactString(text) {
  let redacted = text;

  // Email addresses (simple pattern)
  redacted = redacted.replace(
    /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g,
    '[EMAIL_REDACTED]'
  );

  // IPv4 addresses
  redacted = redacted.replace(
    /\b(?:\d{1,3}\.){3}\d{1,3}\b/g,
    '[IP_REDACTED]'
  );

  // IPv6 addresses (simplified)
  redacted = redacted.replace(
    /\b(?:[0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}\b/g,
    '[IPV6_REDACTED]'
  );

  // Phone numbers (international format)
  redacted = redacted.replace(
    /\+?[\d\s\-\(\)]{10,}/g,
    (match) => {
      // Only redact if it looks like a phone number (starts with + or has enough digits)
      const digitCount = match.replace(/\D/g, '').length;
      if (digitCount >= 10) {
        return '[PHONE_REDACTED]';
      }
      return match;
    }
  );

  // Bearer tokens
  redacted = redacted.replace(
    /Bearer\s+[A-Za-z0-9\-._~+\/]+=*/gi,
    'Bearer [TOKEN_REDACTED]'
  );

  // JWT tokens (simplified - 3 base64 parts separated by dots)
  redacted = redacted.replace(
    /eyJ[A-Za-z0-9_-]*\.eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]*/g,
    '[JWT_REDACTED]'
  );

  // API keys (common patterns: 32+ alphanumeric chars)
  redacted = redacted.replace(
    /\b[A-Za-z0-9]{32,}\b/g,
    (match) => {
      // Only redact if it's not a common word or hash pattern
      if (/^[0-9a-f]{32,}$/i.test(match)) {
        return '[HASH_REDACTED]';
      }
      return match;
    }
  );

  // Credit card numbers (simple Luhn-like pattern)
  redacted = redacted.replace(
    /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g,
    '[CARD_REDACTED]'
  );

  return redacted;
}

/**
 * Redact user input for logging (preserve intent, remove PII)
 */
export function redactUserInput(text) {
  if (typeof text !== 'string') return text;
  
  // Less aggressive - preserve command structure
  let redacted = text;
  
  // Redact only clear PII patterns
  redacted = redacted.replace(
    /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g,
    '[email]'
  );
  
  redacted = redacted.replace(
    /\b(?:\d{1,3}\.){3}\d{1,3}\b/g,
    '[ip]'
  );
  
  return redacted;
}

/**
 * Hash sensitive data for correlation (not encryption, just obfuscation)
 */
export function hashSensitive(value, salt = 'assistant-gateway') {
  if (!value) return null;
  
  // Simple FNV-1a hash (non-cryptographic, for log correlation only)
  let hash = 2166136261;
  const data = `${salt}:${value}`;
  
  for (let i = 0; i < data.length; i++) {
    hash ^= data.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  
  return (hash >>> 0).toString(36);
}
